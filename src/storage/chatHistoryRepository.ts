import { normalizeText } from '../domain/chat/normalize'
import { asksForDailySpending } from '../domain/chat/query/spendingPeriod'
import {
  isCompoundSize,
  type QueryPeriodId,
  type QuerySpec,
  toolTopics,
} from '../domain/chat/query/types'
import type { ChatReceipt, ChatUndo } from '../domain/chat/receipt'
import {
  CHAT_HISTORY_SCHEMA_VERSION,
  type ChatHistoryDocument,
  type ChatStoredConversation,
  type ChatStoredTurn,
  conversationTitleFromTurns,
  MAX_ARCHIVED_CONVERSATIONS,
  MAX_CONVERSATION_TURNS,
  type MovementCardModel,
} from '../domain/chat/session'
import type { SyncKeyValueStore } from './kv'

export const CHAT_HISTORY_KEY = 'sanquincena:chat_history'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T/
const MAX_ITEM_IDS = 20
const POCKET_IDS: ReadonlySet<string> = new Set(['operating', 'remunerated'])

const SINGLE_QUERY_KINDS: Record<Exclude<QuerySpec['kind'], 'compound'>, true> = {
  tool: true,
  what_if: true,
  briefing: true,
  safe_to_spend: true,
  budgets: true,
  payroll: true,
  receipts: true,
  inbox: true,
  movements: true,
  breakdown: true,
  trend: true,
  events: true,
  yields: true,
  balance: true,
  projection: true,
  upcoming: true,
  debts: true,
  receivables: true,
  goals: true,
  vehicle: true,
  affordability: true,
  net_worth: true,
  rate_comparison: true,
  income_split: true,
}
const QUERY_PERIOD_IDS: ReadonlySet<string> = new Set([
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_year',
  'last_year',
  'this_semimonth',
  'last_semimonth',
  'weekend',
  'last_weekend',
  'month_before_last',
  'next_month',
  'next_week',
  'next_7_days',
  'next_30_days',
  'all_time',
  'custom',
])
const QUERY_DIRECTIONS: ReadonlySet<string> = new Set(['past', 'current', 'future'])
const VEHICLE_VIEWS = [
  'contribution',
  'dues',
  'saved',
  'remaining',
  'budget',
  'average',
  'spent_month',
  'spent_year',
  'spent_period',
] as const satisfies readonly QuerySpec['vehicleView'][]
const GOAL_VIEWS = [
  'overview',
  'contribution',
  'saved',
  'remaining',
  'pace',
] as const satisfies readonly QuerySpec['goalView'][]
const REFERENCE_KINDS: ReadonlySet<string> = new Set(['recall', 'events', 'compare_previous'])
const NOTE_TONES: ReadonlySet<string> = new Set(['neutral', 'warning', 'error'])
const AMOUNT_TONES: ReadonlySet<string> = new Set(['neutral', 'positive', 'muted'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' && ISO_TIMESTAMP_RE.test(value) && !Number.isNaN(Date.parse(value))
  )
}

function normalizePeriod(value: unknown): QuerySpec['period'] | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || !QUERY_PERIOD_IDS.has(value.id)) return undefined
  if (typeof value.startISO !== 'string' || !ISO_DATE_RE.test(value.startISO)) return undefined
  if (typeof value.endISO !== 'string' || !ISO_DATE_RE.test(value.endISO)) return undefined
  if (typeof value.label !== 'string') return undefined
  if (typeof value.direction !== 'string' || !QUERY_DIRECTIONS.has(value.direction)) {
    return undefined
  }
  return {
    id: value.id as QueryPeriodId,
    startISO: value.startISO,
    endISO: value.endISO,
    label: value.label,
    direction: value.direction as 'past' | 'current' | 'future',
  }
}

function normalizeQuery(value: unknown, text: string): QuerySpec | undefined {
  if (!isRecord(value) || value.kind !== 'compound') return normalizeSingleQuery(value, text)
  const children = value.queries
  if (value.overflow !== undefined) {
    return value.overflow === true && children === undefined
      ? { kind: 'compound', overflow: true }
      : undefined
  }
  if (!Array.isArray(children) || !isCompoundSize(children.length)) {
    return undefined
  }
  const queries: QuerySpec[] = []
  for (const child of children) {
    // The full message may mention a daily limit only in a different question.
    const normalized = normalizeSingleQuery(child)
    if (!normalized) return undefined
    queries.push(normalized)
  }
  return { kind: 'compound', queries }
}

function normalizeSingleQuery(value: unknown, text?: string): QuerySpec | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.kind !== 'string' || !Object.hasOwn(SINGLE_QUERY_KINDS, value.kind))
    return undefined
  if (value.queries !== undefined || value.overflow !== undefined) return undefined
  const query: QuerySpec = { kind: value.kind as QuerySpec['kind'] }
  if (
    query.kind === 'safe_to_spend' &&
    (value.dailySpending === true ||
      (text !== undefined &&
        value.dailySpending == null &&
        asksForDailySpending(normalizeText(text).text)))
  )
    query.dailySpending = true
  if (query.kind === 'what_if') {
    const amount = value.whatIfAmount ?? value.hypotheticalAmount
    const mode = value.whatIfMode ?? value.hypotheticalMode
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return undefined
    if (mode !== 'income' && mode !== 'expense' && mode !== 'debt_payment') return undefined
    query.whatIfAmount = amount
    query.whatIfMode = mode
    if (isNonEmptyString(value.debtName)) query.debtName = value.debtName
  }
  if (query.kind === 'affordability') {
    const amount = value.whatIfAmount ?? value.hypotheticalAmount
    if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
      query.whatIfAmount = amount
    }
  }
  if (query.kind === 'tool') {
    const topic = toolTopics.find((item) => item === value.topic)
    if (!topic || !isNonEmptyString(value.toolText)) return undefined
    return {
      kind: 'tool',
      topic,
      toolText: value.toolText,
      ...(isNonEmptyString(value.selectionId) ? { selectionId: value.selectionId } : {}),
    }
  }
  if (query.kind === 'vehicle') {
    const view = VEHICLE_VIEWS.find((view) => view === value.vehicleView)
    if (view) query.vehicleView = view
    if (isNonEmptyString(value.vehicleExpense)) query.vehicleExpense = value.vehicleExpense
  }
  if (query.kind === 'goals') {
    const view = GOAL_VIEWS.find((view) => view === value.goalView)
    if (view) query.goalView = view
  }
  const period = normalizePeriod(value.period)
  if (period !== undefined) query.period = period
  const comparePeriod = normalizePeriod(value.comparePeriod)
  if (comparePeriod !== undefined) query.comparePeriod = comparePeriod
  if (typeof value.explicitNet === 'boolean') query.explicitNet = value.explicitNet
  if (
    value.measure === 'average_daily' ||
    value.measure === 'largest_expense' ||
    value.measure === 'savings'
  ) {
    query.measure = value.measure
  }
  if (value.movementKind === 'income' || value.movementKind === 'expense') {
    query.movementKind = value.movementKind
  }
  if (typeof value.category === 'string' && value.category !== '') {
    query.category = value.category
  }
  if (isNonEmptyString(value.pocketId)) {
    query.pocketId = value.pocketId
  }
  if (typeof value.horizonDays === 'number' && Number.isFinite(value.horizonDays)) {
    query.horizonDays = value.horizonDays
  }
  if (value.grouping === 'none' || value.grouping === 'category' || value.grouping === 'month') {
    query.grouping = value.grouping
  }
  if (value.scope === 'paid' || value.scope === 'registered' || value.scope === 'all') {
    query.scope = value.scope
  }
  if (value.compare === 'previous_period' || value.compare === 'same_period_last_year') {
    query.compare = value.compare
  }
  return query
}

function normalizeUndo(value: unknown): ChatUndo | undefined {
  if (!isRecord(value) || typeof value.kind !== 'string') return undefined
  switch (value.kind) {
    case 'delete_rule':
      return isNonEmptyString(value.ruleId)
        ? { kind: 'delete_rule', ruleId: value.ruleId }
        : undefined
    case 'unpay_occurrence':
      return isNonEmptyString(value.occurrenceKey)
        ? { kind: 'unpay_occurrence', occurrenceKey: value.occurrenceKey }
        : undefined
    case 'register_and_pay':
      return isNonEmptyString(value.ruleId) && isNonEmptyString(value.occurrenceKey)
        ? { kind: 'register_and_pay', ruleId: value.ruleId, occurrenceKey: value.occurrenceKey }
        : undefined
    case 'undo_settlement':
      return isNonEmptyString(value.id) ? { kind: 'undo_settlement', id: value.id } : undefined
    case 'uncollect_receivable':
      return isNonEmptyString(value.receivableId)
        ? { kind: 'uncollect_receivable', receivableId: value.receivableId }
        : undefined
    case 'undo_debt_installment':
      return isNonEmptyString(value.debtId)
        ? { kind: 'undo_debt_installment', debtId: value.debtId }
        : undefined
    case 'reverse_transfer':
      if (
        typeof value.from !== 'string' ||
        !POCKET_IDS.has(value.from) ||
        typeof value.to !== 'string' ||
        !POCKET_IDS.has(value.to) ||
        typeof value.amount !== 'number' ||
        !Number.isFinite(value.amount)
      ) {
        return undefined
      }
      return {
        kind: 'reverse_transfer',
        from: value.from as 'operating' | 'remunerated',
        to: value.to as 'operating' | 'remunerated',
        amount: value.amount,
      }
    default:
      return undefined
  }
}

function normalizeReceipt(value: unknown): ChatReceipt | undefined {
  if (!isRecord(value) || !isNonEmptyString(value.summary)) return undefined
  const undo = normalizeUndo(value.undo)
  if (undo === undefined) return undefined
  const receipt: ChatReceipt = { summary: value.summary, undo }
  if (isNonEmptyString(value.movementVersion) && value.movementVersion.length <= 8192)
    receipt.movementVersion = value.movementVersion
  if (isNonEmptyString(value.undoneDetail)) receipt.undoneDetail = value.undoneDetail
  const operation = value.operation
  if (
    isRecord(operation) &&
    isNonEmptyString(operation.label) &&
    isNonEmptyString(operation.title) &&
    typeof operation.amount === 'number' &&
    Number.isFinite(operation.amount) &&
    operation.amount >= 0
  ) {
    receipt.operation = {
      label: operation.label,
      title: operation.title,
      amount: operation.amount,
      ...(isNonEmptyString(operation.detail) ? { detail: operation.detail } : {}),
      ...(isNonEmptyString(operation.destination) ? { destination: operation.destination } : {}),
      ...(operation.positive === true ? { positive: true } : {}),
    }
  }
  if (isNonEmptyString(value.ruleId)) receipt.ruleId = value.ruleId
  if (
    isRecord(value.markPaid) &&
    isNonEmptyString(value.markPaid.ruleId) &&
    isNonEmptyString(value.markPaid.occurrenceKey)
  ) {
    receipt.markPaid = {
      ruleId: value.markPaid.ruleId,
      occurrenceKey: value.markPaid.occurrenceKey,
    }
  }
  return receipt
}

function normalizeMovementCard(value: unknown): MovementCardModel | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.amountLabel !== 'string' || typeof value.title !== 'string') return undefined
  if (typeof value.amountTone !== 'string' || !AMOUNT_TONES.has(value.amountTone)) return undefined
  if (typeof value.titleMuted !== 'boolean' || typeof value.kindAssumed !== 'boolean') {
    return undefined
  }
  if (!Array.isArray(value.metaParts)) return undefined
  const metaParts: MovementCardModel['metaParts'] = []
  for (const part of value.metaParts) {
    if (!isRecord(part) || typeof part.text !== 'string' || typeof part.muted !== 'boolean') {
      return undefined
    }
    metaParts.push({
      text: part.text,
      muted: part.muted,
      ...(typeof part.assumed === 'boolean' ? { assumed: part.assumed } : {}),
    })
  }
  return {
    amountLabel: value.amountLabel,
    amountTone: value.amountTone as MovementCardModel['amountTone'],
    title: value.title,
    titleMuted: value.titleMuted,
    metaParts,
    kindAssumed: value.kindAssumed,
  }
}

function normalizeTurn(value: unknown): ChatStoredTurn | undefined {
  if (!isRecord(value) || !isNonEmptyString(value.id)) return undefined
  switch (value.kind) {
    case 'user':
      return isNonEmptyString(value.text)
        ? { id: value.id, kind: 'user', text: value.text }
        : undefined
    case 'answer': {
      if (typeof value.queryText !== 'string') return undefined
      const query = normalizeQuery(value.query, value.queryText)
      if (query === undefined) return undefined
      const turn: Extract<ChatStoredTurn, { kind: 'answer' }> = {
        id: value.id,
        kind: 'answer',
        query,
        queryText: value.queryText,
      }
      if (typeof value.reference === 'string' && REFERENCE_KINDS.has(value.reference)) {
        turn.reference = value.reference as 'recall' | 'events' | 'compare_previous'
      }
      return turn
    }
    case 'receipt': {
      const receipt = normalizeReceipt(value.receipt)
      if (receipt === undefined || typeof value.label !== 'string') return undefined
      if (typeof value.undone !== 'boolean') return undefined
      const turn: Extract<ChatStoredTurn, { kind: 'receipt' }> = {
        id: value.id,
        kind: 'receipt',
        receipt,
        label: value.label,
        undone: value.undone,
      }
      // The guarded settlement snapshot exists only in the live financial store.
      if (value.historical === true || receipt.undo.kind === 'undo_settlement')
        turn.historical = true
      const movement = normalizeMovementCard(value.movement)
      if (movement !== undefined) turn.movement = movement
      return turn
    }
    case 'note': {
      if (typeof value.title !== 'string' || typeof value.body !== 'string') return undefined
      const turn: Extract<ChatStoredTurn, { kind: 'note' }> = {
        id: value.id,
        kind: 'note',
        title: value.title,
        body: value.body,
      }
      if (typeof value.tone === 'string' && NOTE_TONES.has(value.tone)) {
        turn.tone = value.tone as 'neutral' | 'warning' | 'error'
      }
      return turn
    }
    case 'receipts': {
      if (!Array.isArray(value.itemIds)) return undefined
      const itemIds = value.itemIds.filter(isNonEmptyString).slice(0, MAX_ITEM_IDS)
      if (itemIds.length === 0) return undefined
      return { id: value.id, kind: 'receipts', itemIds }
    }
    default:
      return undefined
  }
}

function normalizeTitle(value: unknown, turns: readonly ChatStoredTurn[]): string {
  if (typeof value === 'string') {
    const title = value.replace(/\s+/g, ' ').trim()
    if (title !== '') return [...title].slice(0, 80).join('')
  }
  return conversationTitleFromTurns(turns)
}

function normalizeConversation(value: unknown): ChatStoredConversation | undefined {
  if (!isRecord(value)) return undefined
  if (!isNonEmptyString(value.id)) return undefined
  if (!isTimestamp(value.startedAtISO) || !isTimestamp(value.updatedAtISO)) {
    return undefined
  }
  if (!Array.isArray(value.turns)) return undefined
  const turns = value.turns
    .map(normalizeTurn)
    .filter((turn): turn is ChatStoredTurn => turn !== undefined)
    .slice(-MAX_CONVERSATION_TURNS)
  if (turns.length === 0) return undefined
  return {
    id: value.id,
    title: normalizeTitle(value.title, turns),
    startedAtISO: value.startedAtISO,
    updatedAtISO: value.updatedAtISO,
    turns,
  }
}

function normalizeDocument(value: unknown): ChatHistoryDocument {
  const empty = emptyChatHistoryDocument()
  if (!isRecord(value) || value.schemaVersion !== CHAT_HISTORY_SCHEMA_VERSION) return empty

  const active = normalizeConversation(value.active) ?? null
  const archived: ChatStoredConversation[] = []
  const seen = new Set<string>(active === null ? [] : [active.id])
  if (Array.isArray(value.archived)) {
    for (const candidate of value.archived) {
      const conversation = normalizeConversation(candidate)
      if (conversation === undefined || seen.has(conversation.id)) continue
      seen.add(conversation.id)
      archived.push(conversation)
    }
  }
  archived.sort((a, b) => b.updatedAtISO.localeCompare(a.updatedAtISO))
  return {
    schemaVersion: CHAT_HISTORY_SCHEMA_VERSION,
    active,
    archived: archived.slice(0, MAX_ARCHIVED_CONVERSATIONS),
  }
}

export function emptyChatHistoryDocument(): ChatHistoryDocument {
  return {
    schemaVersion: CHAT_HISTORY_SCHEMA_VERSION,
    active: null,
    archived: [],
  }
}

export function loadChatHistoryDocument(store: SyncKeyValueStore): ChatHistoryDocument {
  const raw = store.getString(CHAT_HISTORY_KEY)
  if (raw === undefined) return emptyChatHistoryDocument()
  try {
    return normalizeDocument(JSON.parse(raw))
  } catch {
    return emptyChatHistoryDocument()
  }
}

export function saveChatHistoryDocument(store: SyncKeyValueStore, doc: ChatHistoryDocument): void {
  store.set(CHAT_HISTORY_KEY, JSON.stringify(normalizeDocument(doc)))
}
