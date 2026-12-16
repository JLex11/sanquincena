import { parseAmounts } from '../chat/amounts'
import { buildDraftLabel, validateDraft } from '../chat/draft'
import { detectForeignCurrency } from '../chat/foreignCurrency'
import { isNegatedMovement } from '../chat/intent'
import { type Interpretation, isConditionalStepText } from '../chat/interpret'
import { hasAnyPhrase } from '../chat/lexicon'
import { normalizeText } from '../chat/normalize'
import { buildAnswer } from '../chat/query/engine'
import { parseQueryPeriod } from '../chat/query/period'
import type { QueryDirection, QueryKind, QuerySpec, TriageSnapshot } from '../chat/query/types'
import { resolveCandidates } from '../chat/resolve'
import {
  type ChatHandoff,
  type ChatIntent as DomainChatIntent,
  type DraftCandidate,
  EXECUTION_SCORE_THRESHOLD,
  type MovementDraft,
  type ParseResult,
} from '../chat/types'
import { daysInTwelveMonthHorizon, formatCOP } from '../format'
import { OPERATING_POCKET_ID } from '../pockets'
import { projectCashFlow } from '../projection'
import type { Budget, FinancialState, PocketId, ProjectionResult } from '../types'
import {
  type ChatOutput,
  LOCAL_MODEL_FALLBACK_CONFIDENCE,
  type QueryPeriodId as LocalQueryPeriodId,
  parseAndValidateLocalOutput,
} from './contract'

export interface ChatFallbackOptions {
  rawText?: string
  state: FinancialState
  todayISO: string
  projection?: ProjectionResult
  budgets?: readonly Budget[]
  triage?: TriageSnapshot
}

export type ApplyChatFallbackOptions = ChatFallbackOptions

const OPERATING_ALIASES = new Set([
  'principal',
  'cuenta principal',
  'operativa',
  'cuenta operativa',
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

const PERIOD_PHRASES: Record<LocalQueryPeriodId, string> = {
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
  next_7_days: 'próximos 7 días',
  next_30_days: 'próximos 30 días',
  all_time: 'todo el historial',
}

/**
 * True only when the lexical interpretation cannot safely drive the UI:
 * it understood nothing, produced neither candidates nor an answer/handoff,
 * or its best candidate is below the execution threshold.
 */
export function shouldFallbackChat(interpretation: Interpretation): boolean {
  if (interpretation.settlement) return false
  if (interpretation.parsed.intent === 'unknown') return true
  if (
    interpretation.candidates.length === 0 &&
    interpretation.answer === undefined &&
    interpretation.parsed.handoff === undefined
  ) {
    return true
  }
  let bestScore: number | undefined
  for (const candidate of interpretation.candidates) {
    if (bestScore === undefined || candidate.score > bestScore) bestScore = candidate.score
  }
  return bestScore !== undefined && bestScore < EXECUTION_SCORE_THRESHOLD
}

function foldedPocketKey(value: string): string {
  return normalizeText(value).text.trim()
}

function primaryYieldPocketId(state: FinancialState): PocketId | undefined {
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const legacy = active.find((pocket) => pocket.id === 'remunerated' && pocket.rateEA > 0)
  if (legacy !== undefined) return legacy.id
  return active.find((pocket) => pocket.rateEA > 0)?.id
}

function resolvePocketId(name: string | undefined, state: FinancialState): PocketId | undefined {
  if (name === undefined) return undefined
  const raw = name.trim()
  if (raw.length === 0) return undefined
  const folded = foldedPocketKey(raw)
  const active = state.pockets.filter((pocket) => pocket.archived !== true)

  const byId = active.find((pocket) => pocket.id === raw)
  if (byId !== undefined) return byId.id
  const byName = active.find((pocket) => foldedPocketKey(pocket.name) === folded)
  if (byName !== undefined) return byName.id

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
  if (pocket !== undefined) return pocket.name
  if (id === OPERATING_POCKET_ID) return 'Operativa'
  if (id === 'remunerated') return 'Remunerado'
  return fallback ?? id
}

function periodDirection(period: LocalQueryPeriodId, kind: QueryKind): QueryDirection {
  if (period === 'weekend' && (kind === 'projection' || kind === 'upcoming')) return 'future'
  if (period === 'next_7_days' || period === 'next_30_days') return 'future'
  if (
    period === 'yesterday' ||
    period === 'last_week' ||
    period === 'last_weekend' ||
    period === 'last_month' ||
    period === 'last_year'
  ) {
    return 'past'
  }
  return 'current'
}

function buildQuerySpec(
  data: ChatOutput,
  domainIntent: DomainChatIntent,
  state: FinancialState,
  todayISO: string,
): QuerySpec {
  let kind: QueryKind
  switch (domainIntent) {
    case 'query_balance':
      kind = 'balance'
      break
    case 'query_projection':
      kind = 'projection'
      break
    case 'query_upcoming':
      kind = 'upcoming'
      break
    case 'query_debts':
      kind = 'debts'
      break
    case 'query_receivables':
      kind = 'receivables'
      break
    default:
      kind = data.queryKind ?? 'movements'
      break
  }

  const period =
    data.period === undefined
      ? undefined
      : (parseQueryPeriod(
          PERIOD_PHRASES[data.period],
          todayISO,
          periodDirection(data.period, kind),
        ) ?? undefined)
  const pocketId = resolvePocketId(data.pocket, state)
  const movementKind = data.movementKind ?? data.kind

  return {
    kind,
    ...(period !== undefined ? { period } : {}),
    ...(data.horizonDays !== undefined ? { horizonDays: data.horizonDays } : {}),
    ...(movementKind !== undefined ? { movementKind } : {}),
    ...(data.category !== undefined ? { category: data.category } : {}),
    ...(pocketId !== undefined ? { pocketId } : {}),
    ...(data.scope !== undefined ? { scope: data.scope } : {}),
    ...(data.compare !== undefined ? { compare: data.compare } : {}),
  }
}

function buildMovementDraftCandidate(
  data: ChatOutput,
  state: FinancialState,
  todayISO: string,
): DraftCandidate {
  const kind = data.kind ?? 'expense'
  const frequency = data.frequency ?? 'once'
  const startDateISO = data.date ?? todayISO
  const pocketId = resolvePocketId(data.pocket, state) ?? OPERATING_POCKET_ID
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
  if (data.kind !== undefined) provenance.kind = 'explicit'
  if (data.title !== undefined) provenance.title = 'explicit'
  if (data.amount !== undefined) provenance.amount = 'explicit'
  provenance.frequency = data.frequency !== undefined ? 'explicit' : 'default'
  provenance.startDate = data.date !== undefined ? 'explicit' : 'default'
  if (data.category !== undefined) provenance.category = 'explicit'
  provenance.pocket = data.pocket !== undefined ? 'explicit' : 'default'

  const draft: MovementDraft = {
    kind,
    ...(data.title !== undefined ? { title: data.title } : {}),
    ...(data.amount !== undefined ? { amount: data.amount } : {}),
    frequency,
    startDateISO,
    ...(validDayOfMonth !== undefined ? { dayOfMonth: validDayOfMonth } : {}),
    ...(frequency === 'semimonthly' ? { semimonthlyDays: [15, 30] as [number, number] } : {}),
    ...(data.category !== undefined ? { category: data.category } : {}),
    pocketId,
    provenance,
    ambiguousAmount: false,
  }

  const missing = validateDraft(draft)
  let score = 0.6
  if (draft.amount !== undefined) score += 0.1
  if (draft.category !== undefined) score += 0.05
  if (data.date !== undefined) score += 0.05
  if (draft.title === undefined) score -= 0.05
  score = Math.min(1, Math.max(0, score))
  if (missing.length > 0) score = Math.min(score, EXECUTION_SCORE_THRESHOLD - 0.05)

  return {
    id: 'local-1',
    intent: 'create_movement',
    draft,
    label: buildDraftLabel(draft, todayISO),
    score,
    missing,
    registrationMode: data.paid === true ? 'register_and_pay' : 'register',
    ...(draft.title === undefined ? { warning: 'Ponle un nombre para encontrarlo después.' } : {}),
  }
}

function buildHandoff(
  data: ChatOutput,
  domainIntent: DomainChatIntent,
  state: FinancialState,
): ChatHandoff | undefined {
  if (domainIntent === 'create_debt') {
    const name = data.title ?? data.debtor
    const amountLabel = data.amount !== undefined ? `Deuda ${formatCOP(data.amount)}` : 'Deuda'
    return {
      intent: 'create_debt',
      label: `${amountLabel}${name !== undefined ? ` · ${name}` : ''}`,
      prefill: {
        ...(name !== undefined ? { name } : {}),
        ...(data.amount !== undefined ? { balance: data.amount } : {}),
        ...(data.monthlyPayment !== undefined ? { monthlyPayment: data.monthlyPayment } : {}),
      },
    }
  }
  if (domainIntent === 'create_receivable') {
    const amountLabel =
      data.amount !== undefined ? `Por cobrar ${formatCOP(data.amount)}` : 'Por cobrar'
    return {
      intent: 'create_receivable',
      label: `${amountLabel}${data.title !== undefined ? ` · ${data.title}` : ''}`,
      prefill: {
        ...(data.debtor !== undefined ? { debtor: data.debtor } : {}),
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
        ...(data.date !== undefined ? { expectedDateISO: data.date } : {}),
      },
    }
  }
  if (domainIntent === 'transfer_pockets') {
    const parsedFrom = resolvePocketId(data.from, state)
    const from = parsedFrom ?? OPERATING_POCKET_ID
    const to = data.to !== undefined ? resolvePocketId(data.to, state) : undefined
    const fromLabel = pocketLabel(state, from, data.from)
    const direction =
      to !== undefined ? `${fromLabel} → ${pocketLabel(state, to, data.to)}` : fromLabel
    const amountLabel = data.amount !== undefined ? ` ${formatCOP(data.amount)}` : ''
    return {
      intent: 'transfer_pockets',
      ...(parsedFrom === undefined ? { fromAssumed: true } : {}),
      label: `Transferencia${amountLabel} · ${direction}`,
      prefill: {
        from,
        ...(to !== undefined ? { to } : {}),
        ...(data.amount !== undefined ? { amount: data.amount } : {}),
      },
    }
  }
  return undefined
}

function supportsAction(data: ChatOutput, parsed: ParseResult, rawText: string): boolean {
  if (
    parsed.intent.startsWith('query_') ||
    isConditionalStepText(rawText) ||
    isNegatedMovement(parsed.normalized)
  )
    return false
  if (
    /\b(?:gana hasta|genera hasta|podria ganar|podria gastar|podria pagar|puedo pagar)\b/.test(
      parsed.normalized,
    )
  )
    return false
  // Normalization joins the digits of "12/11/2026" and "18:30". Mask these
  // before checking the original utterance against the lexical entities.
  const masked = rawText.replace(/\b(?:\d{1,4}[-/]\d{1,2}(?:[-/]\d{1,4})?|\d{1,2}:\d{2})\b/g, ' ')
  const maskedAmounts = masked === rawText ? undefined : parseAmounts(normalizeText(masked).text)
  const duration = /^\s*(?:dias?|semanas?|quincenas?|mes(?:es)?|anos?|horas?|minutos?|cuotas)\b/
  return [data.amount, data.monthlyPayment].every((value) => {
    if (value === undefined) return true
    if (
      maskedAmounts &&
      !maskedAmounts.some((amount) => !amount.ambiguous && amount.value === value)
    )
      return false
    return parsed.entities.amounts.some(
      (amount) =>
        !amount.ambiguous &&
        amount.value === value &&
        !duration.test(parsed.normalized.slice(amount.end)),
    )
  })
}

function freshParsed(base: Interpretation, intent: DomainChatIntent): ParseResult {
  const parsed: ParseResult = {
    ...base.parsed,
    intent,
    confidence: LOCAL_MODEL_FALLBACK_CONFIDENCE,
    candidates: [],
    missing: [],
  }
  delete parsed.query
  delete parsed.handoff
  return parsed
}

/**
 * Converts a valid local-model CHAT output into a real Interpretation.
 * Returns null for invalid JSON or `unknown` so the caller keeps the
 * lexical interpretation untouched.
 */
export function applyChatFallback(
  rawJson: string,
  baseInterpretation: Interpretation,
  options: ChatFallbackOptions,
): Interpretation | null {
  const parsedOutput = parseAndValidateLocalOutput('CHAT', rawJson)
  if (!parsedOutput.ok) return null
  const data = parsedOutput.data
  if (data.intent === 'unknown') return null

  const domainIntent = data.intent as DomainChatIntent
  const parsed = freshParsed(baseInterpretation, domainIntent)

  if (
    domainIntent === 'query_movements' ||
    domainIntent === 'query_balance' ||
    domainIntent === 'query_projection' ||
    domainIntent === 'query_upcoming' ||
    domainIntent === 'query_debts' ||
    domainIntent === 'query_receivables'
  ) {
    const query = buildQuerySpec(data, domainIntent, options.state, options.todayISO)
    const projection =
      options.projection ??
      projectCashFlow(options.state, {
        startDateISO: options.todayISO,
        horizonDays: daysInTwelveMonthHorizon(options.todayISO),
      })
    const answer = buildAnswer(query, options.state, options.todayISO, projection, {
      budgets: options.budgets,
      triage: options.triage,
    })
    parsed.query = query
    return { parsed, candidates: [], query, answer }
  }

  const base = baseInterpretation.parsed
  if (!supportsAction(data, base, options.rawText ?? base.normalized)) return null

  // The deployed grammar uses mark_paid for outgoing payments. Only route
  // that code to debt review when the user also named a debt in the text.
  const collect = domainIntent === 'collect_receivable'
  const payDebt =
    domainIntent === 'mark_paid' &&
    data.kind === 'expense' &&
    /\b(?:deuda|cuota|prestamo|credito|tarjeta|capital|abono)\b/.test(base.normalized)
  if (collect || payDebt) {
    const party = (collect ? data.debtor : data.title)?.trim()
    const raw = options.rawText ?? base.normalized
    if (
      !party ||
      !hasAnyPhrase(base.normalized, [normalizeText(party).text]) ||
      detectForeignCurrency(raw) ||
      /[¿?]/.test(raw) ||
      /\b(?:no|nunca|simula|si|podria|voy a)\b/.test(base.normalized) ||
      base.entities.amounts.length > 1 ||
      base.entities.dates.length > 1 ||
      base.entities.pockets.length > 1
    )
      return null
    const dateISO = base.entities.dates[0]?.dateISO ?? options.todayISO
    if (data.date && data.date !== dateISO) return null
    const amount = base.entities.amounts[0]
    if (amount?.ambiguous) return null
    parsed.intent = collect ? 'collect_receivable' : 'pay_debt'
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
        pocketId: base.entities.pockets[0]?.pocketId,
      },
    }
  }

  if (
    domainIntent === 'create_debt' ||
    domainIntent === 'create_receivable' ||
    domainIntent === 'transfer_pockets'
  ) {
    const handoff = buildHandoff(data, domainIntent, options.state)
    if (handoff !== undefined) parsed.handoff = handoff
    return { parsed, candidates: [] }
  }

  if (domainIntent === 'create_movement' || domainIntent === 'mark_paid') {
    const candidate = buildMovementDraftCandidate(data, options.state, options.todayISO)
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
