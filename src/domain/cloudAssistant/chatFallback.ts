/**
 * Translates validated Gemini NLU outputs into executable SanQuincena
 * Interpretations using the deterministic query engine and draft resolvers.
 *
 * Money-safety invariants match localModel/chatFallback.ts:
 * - Queries compute locally and answer directly.
 * - Actions never execute automatically and reject amounts not present in
 *   the user's raw message.
 */

import { parseAmounts } from '../chat/amounts'
import { buildDraftLabel, validateDraft } from '../chat/draft'
import { detectForeignCurrency } from '../chat/foreignCurrency'
import { isNegatedMovement } from '../chat/intent'
import { type Interpretation, isConditionalStepText } from '../chat/interpret'
import { hasAnyPhrase } from '../chat/lexicon'
import { normalizeText } from '../chat/normalize'
import { buildBoundAnswer } from '../chat/query/engine'
import { parseQueryPeriod } from '../chat/query/period'
import type {
  AnswerClarifySuggestion,
  ChatAnswer,
  QueryDirection,
  QueryPeriod,
  QuerySpec,
  TriageSnapshot,
} from '../chat/query/types'
import { resolveCandidates } from '../chat/resolve'
import {
  type ChatHandoff,
  type ChatIntent as DomainChatIntent,
  type DraftCandidate,
  EXECUTION_SCORE_THRESHOLD,
  type MovementDraft,
  type ParseResult,
} from '../chat/types'
import { daysInTwelveMonthHorizon, formatCOP, formatSpanishDate } from '../format'
import { OPERATING_POCKET_ID } from '../pockets'
import { projectCashFlow } from '../projection'
import type { Budget, FinancialState, PocketId, ProjectionResult } from '../types'
import type {
  CloudActionPayload,
  CloudChatOutput,
  CloudPeriodPreset,
  CloudQueryPayload,
} from './contract'

export interface CloudChatFallbackOptions {
  rawText?: string
  state: FinancialState
  todayISO: string
  projection?: ProjectionResult
  payCycleDays?: readonly number[]
  budgets?: readonly Budget[]
  triage?: TriageSnapshot
}

const CLOUD_CONFIDENCE = 0.85

const OPERATING_ALIASES = new Set([
  'principal',
  'cuenta principal',
  'operativa',
  'cuenta operativa',
  'debito',
  'cuenta debito',
  'operating',
])
const REMUNERATED_ALIASES = new Set([
  'ahorro',
  'ahorros',
  'remunerada',
  'remunerado',
  'cuenta remunerada',
  'cuenta que renta',
  'alcancia',
  'bolsillo remunerado',
])

const PERIOD_PHRASES: Record<CloudPeriodPreset, string> = {
  today: 'hoy',
  yesterday: 'ayer',
  this_week: 'esta semana',
  last_week: 'la semana pasada',
  weekend: 'fin de semana',
  last_weekend: 'fin de semana pasado',
  this_month: 'este mes',
  last_month: 'el mes pasado',
  this_year: 'este año',
  last_year: 'el año pasado',
  this_semimonth: 'esta quincena',
  last_semimonth: 'quincena anterior',
  month_before_last: 'mes antepasado',
  next_month: 'próximo mes',
  next_week: 'próxima semana',
  next_7_days: 'próximos 7 días',
  next_30_days: 'próximos 30 días',
  all_time: 'todo el historial',
}

export function isEmptyStateClarify(answer: ChatAnswer): boolean {
  return answer.kind === 'clarify' && /^(?:Sin\s|Aún no hay\s|No hay\s)/i.test(answer.title.trim())
}

export const CLOUD_PREFETCH_DEBOUNCE_MS = 850

/**
 * True when a paused input is complete enough to prefetch from Gemini without
 * burning quota on short prefixes while the user is still typing.
 */
export function shouldCloudPrefetch(text: string, interpretation: Interpretation | null): boolean {
  if (!interpretation) return false
  const trimmed = text.trim()
  const enoughText =
    (trimmed.length >= 6 && /\s/.test(trimmed)) || (trimmed.length >= 4 && trimmed.endsWith('?'))
  if (!enoughText) return false
  if (detectForeignCurrency(trimmed)) return false
  return shouldCloudFallback(interpretation)
}

/**
 * Smart-fallback gate: call Gemini only when the lexical engine produced no
 * reliable executable result or returned a genuine ambiguity clarify prompt
 * (skipping valid empty-state answers like "Sin deudas" or "Sin movimientos").
 */
export function shouldCloudFallback(interpretation: Interpretation): boolean {
  if (interpretation.settlement) return false
  if (interpretation.parsed.intent === 'unknown') return true
  if (interpretation.answer?.kind === 'clarify') {
    return !isEmptyStateClarify(interpretation.answer)
  }
  if (
    interpretation.candidates.length === 0 &&
    interpretation.answer === undefined &&
    interpretation.parsed.handoff === undefined
  ) {
    return true
  }
  let best: (typeof interpretation.candidates)[number] | undefined
  for (const candidate of interpretation.candidates) {
    if (best === undefined || candidate.score > best.score) best = candidate
  }
  if (best !== undefined && (best.score < EXECUTION_SCORE_THRESHOLD || best.missing.length > 0)) {
    return true
  }
  return false
}

function foldedKey(value: string): string {
  return normalizeText(value).text.trim()
}

function primaryYieldPocketId(state: FinancialState): PocketId | undefined {
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const legacy = active.find((pocket) => pocket.id === 'remunerated' && pocket.rateEA > 0)
  if (legacy !== undefined) return legacy.id
  return active.find((pocket) => pocket.rateEA > 0)?.id
}

function resolvePocketId(name: string | undefined, state: FinancialState): PocketId | undefined {
  if (!name) return undefined
  const raw = name.trim()
  if (raw === '') return undefined
  const folded = foldedKey(raw)
  const active = state.pockets.filter((pocket) => pocket.archived !== true)

  const byId = active.find((pocket) => pocket.id === raw)
  if (byId) return byId.id
  const byName = active.find((pocket) => foldedKey(pocket.name) === folded)
  if (byName) return byName.id
  const bySubstring = active.find((pocket) => {
    const pName = foldedKey(pocket.name)
    return pName.includes(folded) || folded.includes(pName)
  })
  if (bySubstring) return bySubstring.id

  if (OPERATING_ALIASES.has(folded)) return OPERATING_POCKET_ID
  if (REMUNERATED_ALIASES.has(folded)) {
    if (active.some((pocket) => pocket.id === 'remunerated')) return 'remunerated'
    return (
      primaryYieldPocketId(state) ?? active.find((pocket) => pocket.id !== OPERATING_POCKET_ID)?.id
    )
  }
  return undefined
}

function pocketLabel(state: FinancialState, id: PocketId, fallback?: string): string {
  const pocket = state.pockets.find((item) => item.id === id)
  if (pocket) return pocket.name
  if (id === OPERATING_POCKET_ID) return 'Operativa'
  if (id === 'remunerated') return 'Remunerado'
  return fallback ?? id
}

function periodDirection(
  preset: CloudPeriodPreset,
  queryKind: CloudQueryPayload['queryKind'],
): QueryDirection {
  if (preset === 'weekend' && (queryKind === 'projection' || queryKind === 'upcoming')) {
    return 'future'
  }
  if (
    preset === 'next_7_days' ||
    preset === 'next_30_days' ||
    preset === 'next_week' ||
    preset === 'next_month'
  ) {
    return 'future'
  }
  if (
    preset === 'yesterday' ||
    preset === 'last_week' ||
    preset === 'last_weekend' ||
    preset === 'last_month' ||
    preset === 'last_year' ||
    preset === 'last_semimonth' ||
    preset === 'month_before_last'
  ) {
    return 'past'
  }
  return 'current'
}

function resolveCloudPeriod(payload: CloudQueryPayload, todayISO: string): QueryPeriod | undefined {
  if (payload.startISO && payload.endISO) {
    const direction: QueryDirection =
      payload.endISO < todayISO ? 'past' : payload.startISO > todayISO ? 'future' : 'current'
    const fallbackLabel =
      payload.startISO === payload.endISO
        ? formatSpanishDate(payload.startISO, 'short')
        : `${formatSpanishDate(payload.startISO, 'short')} – ${formatSpanishDate(payload.endISO, 'short')}`
    return {
      id: 'custom',
      startISO: payload.startISO,
      endISO: payload.endISO,
      label: payload.periodLabel?.trim() || fallbackLabel,
      direction,
    }
  }
  if (payload.periodPreset) {
    return (
      parseQueryPeriod(
        PERIOD_PHRASES[payload.periodPreset],
        todayISO,
        periodDirection(payload.periodPreset, payload.queryKind),
      ) ?? undefined
    )
  }
  return undefined
}

const SEARCH_NOISE_WORDS = new Set([
  'gaste',
  'gasto',
  'gastos',
  'derroche',
  'mecatie',
  'solte',
  'pague',
  'pago',
  'pagos',
  'compre',
  'compra',
  'compras',
  'movimiento',
  'movimientos',
  'ingreso',
  'ingresos',
  'plata',
  'dinero',
  'lucas',
  'total',
  'saldo',
  'debito',
  'credito',
  'deuda',
  'deudas',
  'todo',
  'todos',
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'en',
  'por',
  'para',
  'con',
  'sin',
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'que',
  'como',
  'cual',
  'cuanto',
])

const LEADING_SEARCH_PREFIX_RE =
  /^(?:(?:en|de|del|al|para|por|con)\s+)?(?:(?:el|la|los|las|un|una|mi|mis)\s+)?/i

export function sanitizeCloudSearch(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  let cleaned = raw.trim()
  for (let i = 0; i < 2; i += 1) {
    const next = cleaned.replace(LEADING_SEARCH_PREFIX_RE, '').trim()
    if (next === cleaned) break
    cleaned = next
  }
  const normalized = normalizeText(cleaned).text.trim()
  if (normalized.length < 2 || SEARCH_NOISE_WORDS.has(normalized)) return undefined
  return cleaned
}

function toQuerySpec(
  payload: CloudQueryPayload,
  state: FinancialState,
  todayISO: string,
  rawText?: string,
): QuerySpec {
  const needsPeriodFallback =
    rawText !== undefined &&
    payload.startISO === undefined &&
    payload.endISO === undefined &&
    payload.periodPreset === undefined &&
    (payload.queryKind === 'movements' ||
      payload.queryKind === 'events' ||
      payload.queryKind === 'breakdown' ||
      payload.queryKind === 'trend')
  const period =
    resolveCloudPeriod(payload, todayISO) ??
    (needsPeriodFallback
      ? (parseQueryPeriod(normalizeText(rawText).text, todayISO, 'past') ?? undefined)
      : undefined)
  const pocketId = resolvePocketId(payload.pocket, state)
  const search = sanitizeCloudSearch(payload.search)
  return {
    kind: payload.queryKind,
    ...(period ? { period } : {}),
    ...(payload.movementKind ? { movementKind: payload.movementKind } : {}),
    ...(!search && payload.category ? { category: payload.category } : {}),
    ...(payload.excludeCategory ? { excludeCategory: payload.excludeCategory } : {}),
    ...(search ? { search } : {}),
    ...(pocketId ? { pocketId } : {}),
    ...(payload.scope ? { scope: payload.scope } : {}),
    ...(payload.compare ? { compare: payload.compare } : {}),
    ...(payload.horizonDays ? { horizonDays: payload.horizonDays } : {}),
    ...(payload.grouping ? { grouping: payload.grouping } : {}),
    ...(payload.minAmount ? { minAmount: payload.minAmount } : {}),
    ...(payload.maxAmount ? { maxAmount: payload.maxAmount } : {}),
    ...(payload.limit ? { limit: payload.limit } : {}),
    ...(payload.sortBy ? { sortBy: payload.sortBy } : {}),
    ...(payload.sourceFilter ? { sourceFilter: payload.sourceFilter } : {}),
    ...(payload.measure ? { measure: payload.measure } : {}),
    ...(payload.whatIfAmount ? { whatIfAmount: payload.whatIfAmount } : {}),
    ...(payload.whatIfMode ? { whatIfMode: payload.whatIfMode } : {}),
    ...(payload.debtName ? { debtName: payload.debtName.trim() } : {}),
  }
}

function intentForQueryKind(queryKind: CloudQueryPayload['queryKind']): DomainChatIntent {
  switch (queryKind) {
    case 'balance':
    case 'safe_to_spend':
      return 'query_balance'
    case 'projection':
      return 'query_projection'
    case 'upcoming':
      return 'query_upcoming'
    case 'debts':
      return 'query_debts'
    case 'receivables':
      return 'query_receivables'
    default:
      return 'query_movements'
  }
}

function freshParsed(base: Interpretation, intent: DomainChatIntent): ParseResult {
  const parsed: ParseResult = {
    ...base.parsed,
    intent,
    confidence: CLOUD_CONFIDENCE,
    candidates: [],
    missing: [],
  }
  delete parsed.query
  delete parsed.handoff
  return parsed
}

function matchesParsedAmount(
  amount: ParseResult['entities']['amounts'][number],
  value: number,
  normalized: string,
  duration: RegExp,
): boolean {
  if (duration.test(normalized.slice(amount.end))) return false
  if (!amount.ambiguous) return amount.value === value
  return amount.value === value || amount.value * 1_000 === value
}

function supportsAction(action: CloudActionPayload, parsed: ParseResult, rawText: string): boolean {
  if (isConditionalStepText(rawText) || isNegatedMovement(parsed.normalized)) return false
  if (
    /\b(?:gana hasta|genera hasta|podria ganar|podria gastar|podria pagar|puedo pagar)\b/.test(
      parsed.normalized,
    )
  ) {
    return false
  }
  const masked = rawText.replace(/\b(?:\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?|\d{1,2}:\d{2})\b/g, ' ')
  const maskedNorm = normalizeText(masked).text
  const maskedAmounts = masked === rawText ? undefined : parseAmounts(maskedNorm)
  const duration = /^\s*(?:dias?|semanas?|quincenas?|mes(?:es)?|anos?|horas?|minutos?|cuotas)\b/
  return [action.amount, action.monthlyPayment].every((value) => {
    if (value === undefined) return true
    if (
      maskedAmounts &&
      !maskedAmounts.some((amount) => matchesParsedAmount(amount, value, maskedNorm, duration))
    ) {
      return false
    }
    return parsed.entities.amounts.some((amount) =>
      matchesParsedAmount(amount, value, parsed.normalized, duration),
    )
  })
}

function isScaledAmbiguousAmount(action: CloudActionPayload, parsed: ParseResult): boolean {
  if (action.amount === undefined) return false
  return parsed.entities.amounts.some(
    (amount) => amount.ambiguous && amount.value * 1_000 === action.amount,
  )
}

function buildMovementDraftCandidate(
  action: CloudActionPayload,
  state: FinancialState,
  todayISO: string,
  ambiguousAmount = false,
): DraftCandidate {
  const kind = action.movementKind ?? 'expense'
  const frequency = action.frequency ?? 'once'
  const startDateISO = action.dateISO ?? todayISO
  const pocketId = resolvePocketId(action.pocket, state) ?? OPERATING_POCKET_ID
  const usesDayOfMonth =
    frequency === 'monthly' ||
    frequency === 'semiannual' ||
    frequency === 'annual' ||
    frequency === 'monthly_buffer'
  const dayOfMonth = usesDayOfMonth ? Number.parseInt(startDateISO.slice(8, 10), 10) : undefined
  const validDayOfMonth =
    dayOfMonth !== undefined && Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31
      ? dayOfMonth
      : undefined

  const provenance: MovementDraft['provenance'] = {}
  if (action.movementKind) provenance.kind = 'explicit'
  if (action.title) provenance.title = 'explicit'
  if (action.amount !== undefined) provenance.amount = 'explicit'
  provenance.frequency = action.frequency ? 'explicit' : 'default'
  provenance.startDate = action.dateISO ? 'explicit' : 'default'
  if (action.category) provenance.category = 'explicit'
  provenance.pocket = action.pocket ? 'explicit' : 'default'

  const draft: MovementDraft = {
    kind,
    ...(action.title ? { title: action.title } : {}),
    ...(action.amount !== undefined ? { amount: action.amount } : {}),
    frequency,
    startDateISO,
    ...(validDayOfMonth !== undefined ? { dayOfMonth: validDayOfMonth } : {}),
    ...(frequency === 'semimonthly' ? { semimonthlyDays: [15, 30] as [number, number] } : {}),
    ...(action.category ? { category: action.category } : {}),
    pocketId,
    provenance,
    ambiguousAmount,
  }

  const missing = validateDraft(draft)
  let score = 0.65
  if (draft.amount !== undefined) score += 0.1
  if (draft.category) score += 0.05
  if (action.dateISO) score += 0.05
  if (!draft.title) score -= 0.05
  score = Math.min(1, Math.max(0, score))
  if (missing.length > 0) score = Math.min(score, EXECUTION_SCORE_THRESHOLD - 0.05)

  return {
    id: 'cloud-1',
    intent: 'create_movement',
    draft,
    label: buildDraftLabel(draft, todayISO),
    score,
    missing,
    registrationMode: action.paid === true ? 'register_and_pay' : 'register',
    ...(!draft.title ? { warning: 'Ponle un nombre para encontrarlo después.' } : {}),
  }
}

function buildHandoff(action: CloudActionPayload, state: FinancialState): ChatHandoff | undefined {
  if (action.intent === 'create_debt') {
    const name = action.title ?? action.debtor
    const amountLabel = action.amount !== undefined ? `Deuda ${formatCOP(action.amount)}` : 'Deuda'
    return {
      intent: 'create_debt',
      label: `${amountLabel}${name ? ` · ${name}` : ''}`,
      prefill: {
        ...(name ? { name } : {}),
        ...(action.amount !== undefined ? { balance: action.amount } : {}),
        ...(action.monthlyPayment !== undefined ? { monthlyPayment: action.monthlyPayment } : {}),
      },
    }
  }
  if (action.intent === 'create_receivable') {
    const amountLabel =
      action.amount !== undefined ? `Por cobrar ${formatCOP(action.amount)}` : 'Por cobrar'
    return {
      intent: 'create_receivable',
      label: `${amountLabel}${action.title ? ` · ${action.title}` : ''}`,
      prefill: {
        ...(action.debtor ? { debtor: action.debtor } : {}),
        ...(action.title ? { title: action.title } : {}),
        ...(action.amount !== undefined ? { amount: action.amount } : {}),
        ...(action.dateISO ? { expectedDateISO: action.dateISO } : {}),
      },
    }
  }
  if (action.intent === 'transfer_pockets') {
    const parsedFrom = resolvePocketId(action.from, state)
    const from = parsedFrom ?? OPERATING_POCKET_ID
    const to = action.to ? resolvePocketId(action.to, state) : undefined
    const fromLabel = pocketLabel(state, from, action.from)
    const direction = to ? `${fromLabel} → ${pocketLabel(state, to, action.to)}` : fromLabel
    const amountLabel = action.amount !== undefined ? ` ${formatCOP(action.amount)}` : ''
    return {
      intent: 'transfer_pockets',
      ...(parsedFrom === undefined ? { fromAssumed: true } : {}),
      label: `Transferencia${amountLabel} · ${direction}`,
      prefill: {
        from,
        ...(to ? { to } : {}),
        ...(action.amount !== undefined ? { amount: action.amount } : {}),
      },
    }
  }
  return undefined
}

export function applyCloudChatFallback(
  output: CloudChatOutput,
  baseInterpretation: Interpretation,
  options: CloudChatFallbackOptions,
): Interpretation | null {
  if (output.kind === 'unknown') return null

  if (output.kind === 'query') {
    const query = toQuerySpec(output.query, options.state, options.todayISO, options.rawText)
    const projection =
      options.projection ??
      projectCashFlow(options.state, {
        startDateISO: options.todayISO,
        horizonDays: daysInTwelveMonthHorizon(options.todayISO),
      })
    const answer = buildBoundAnswer(query, options.state, options.todayISO, projection, {
      payCycleDays: options.payCycleDays,
      budgets: options.budgets,
      triage: options.triage,
    })
    const parsed = freshParsed(baseInterpretation, intentForQueryKind(output.query.queryKind))
    parsed.query = query
    return { parsed, candidates: [], query, answer }
  }

  if (output.kind === 'clarify') {
    const suggestions: AnswerClarifySuggestion[] = (output.suggestions ?? [])
      .map((item): AnswerClarifySuggestion | null => {
        if (!item.query) return null
        return {
          label: item.label,
          patch: toQuerySpec(item.query, options.state, options.todayISO),
        }
      })
      .filter((item): item is AnswerClarifySuggestion => item !== null)
    const query: QuerySpec = { kind: 'balance' }
    const parsed = freshParsed(baseInterpretation, 'query_balance')
    parsed.query = query
    return {
      parsed,
      candidates: [],
      query,
      answer: {
        kind: 'clarify',
        title: output.title,
        body: output.body,
        suggestions,
      },
    }
  }

  const base = baseInterpretation.parsed
  const rawText = options.rawText ?? base.normalized
  const action = output.action
  if (!supportsAction(action, base, rawText)) return null

  if (action.intent === 'collect_receivable' || action.intent === 'pay_debt') {
    const collect = action.intent === 'collect_receivable'
    const party = (collect ? action.debtor : action.title)?.trim()
    if (
      !party ||
      !hasAnyPhrase(base.normalized, [normalizeText(party).text]) ||
      detectForeignCurrency(rawText) ||
      /[¿?]/.test(rawText) ||
      /\b(?:no|nunca|simula|si|podria|voy a)\b/.test(base.normalized) ||
      base.entities.amounts.length > 1 ||
      base.entities.dates.length > 1 ||
      base.entities.pockets.length > 1
    ) {
      return null
    }
    const dateISO = action.dateISO ?? base.entities.dates[0]?.dateISO ?? options.todayISO
    const amount = base.entities.amounts[0]
    if (amount?.ambiguous) return null
    const parsed = freshParsed(baseInterpretation, collect ? 'collect_receivable' : 'pay_debt')
    return {
      parsed,
      candidates: [],
      settlement: {
        direction: collect ? 'collect' : 'pay',
        ...(!collect && /\btarjeta\b/.test(base.normalized) ? { cardOnly: true } : {}),
        party,
        dateISO,
        affectsCash: true,
        amount: amount?.value,
        pocketId:
          resolvePocketId(action.pocket, options.state) ?? base.entities.pockets[0]?.pocketId,
      },
    }
  }

  const parsed = freshParsed(baseInterpretation, action.intent)
  if (
    action.intent === 'create_debt' ||
    action.intent === 'create_receivable' ||
    action.intent === 'transfer_pockets'
  ) {
    const handoff = buildHandoff(action, options.state)
    if (!handoff) return null
    parsed.handoff = handoff
    return { parsed, candidates: [] }
  }

  if (action.intent === 'create_movement' || action.intent === 'mark_paid') {
    const candidate = buildMovementDraftCandidate(
      action,
      options.state,
      options.todayISO,
      isScaledAmbiguousAmount(action, base),
    )
    parsed.candidates = [candidate]
    parsed.missing = candidate.missing
    const candidates = resolveCandidates([candidate], {
      state: options.state,
      todayISO: options.todayISO,
    })
    return { parsed, candidates }
  }

  return null
}
