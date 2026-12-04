import { clampDayOfMonth, daysBetweenISO, formatCOP, formatSpanishDate } from '../format'
import type { FinancialState, MovementRule } from '../types'
import { normalizeText, tokenizeNormalized } from './normalize'
import type { ChatCandidate, DraftCandidate, MarkPaidCandidate, MovementDraft } from './types'

const RULE_MATCH_THRESHOLD = 0.6
const PAST_WINDOW_DAYS = 31
const FUTURE_WINDOW_DAYS = 15

const TITLE_STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'en',
  'por',
  'para',
  'con',
  'y',
  'e',
  'o',
  'a',
  'al',
  'que',
  'mi',
  'mis',
  'me',
  'se',
  'lo',
  'le',
  'les',
  'su',
  'sus',
  'hoy',
  'ayer',
  'manana',
  'este',
  'esta',
  'cada',
  'todos',
  'todas',
  'mas',
  'menos',
  'gasto',
  'gastos',
  'ingreso',
  'ingresos',
  'pago',
  'pague',
  'pagar',
  'compre',
  'gaste',
  'recibi',
])

export interface ResolveContext {
  state: FinancialState
  todayISO: string
}

function normalizeWords(value: string): string[] {
  return tokenizeNormalized(normalizeText(value).text)
    .map((token) => token.text)
    .filter((token) => token.length > 2 && !TITLE_STOPWORDS.has(token))
}

function sameTitle(a: string, b: string): boolean {
  return normalizeText(a).text === normalizeText(b).text
}

/**
 * Containment-style overlap: "arriendo" vs "arriendo apartamento" counts as a
 * strong match, while a shared generic token does not dominate a longer title.
 */
function titleOverlap(a: string, b: string): number {
  const left = new Set(normalizeWords(a))
  const right = new Set(normalizeWords(b))
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) {
    if (right.has(token)) shared += 1
  }
  return shared / Math.min(left.size, right.size)
}

function shiftYearMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 }
}

function ruleDatesAround(rule: MovementRule, todayISO: string): string[] {
  const todayYear = Number.parseInt(todayISO.slice(0, 4), 10)
  const todayMonth = Number.parseInt(todayISO.slice(5, 7), 10)
  const startYear = Number.parseInt(rule.startDateISO.slice(0, 4), 10)
  const startMonth = Number.parseInt(rule.startDateISO.slice(5, 7), 10)
  const startDay = Number.parseInt(rule.startDateISO.slice(8, 10), 10)
  const day = rule.frequency === 'once' ? startDay : (rule.dayOfMonth ?? startDay)

  const dates: string[] = []
  const push = (year: number, month: number) => {
    const candidate = clampDayOfMonth(year, month, day)
    if (candidate < rule.startDateISO) return
    if (rule.endDateISO && candidate > rule.endDateISO) return
    dates.push(candidate)
  }

  if (rule.frequency === 'once') {
    dates.push(rule.startDateISO)
    return dates
  }

  if (rule.frequency === 'semiannual') {
    const months =
      rule.semiannualMonths ?? ([startMonth, ((startMonth + 5) % 12) + 1] as [number, number])
    for (let year = todayYear - 1; year <= todayYear + 1; year += 1) {
      if (year < startYear) continue
      for (const month of months) push(year, month)
    }
    return dates
  }

  for (let offset = -2; offset <= 2; offset += 1) {
    const shifted = shiftYearMonth(todayYear, todayMonth, offset)
    if (shifted.year < startYear) continue
    push(shifted.year, shifted.month)
  }
  return dates
}

interface Occurrence {
  key: string
  dateISO: string
}

/** Nearest unpaid, non-skipped occurrence; prefers a recent past occurrence. */
export function findNearestOccurrence(
  rule: MovementRule,
  state: FinancialState,
  todayISO: string,
): Occurrence | null {
  const occurrences: Occurrence[] = []
  for (const originalDateISO of ruleDatesAround(rule, todayISO)) {
    const key = `${rule.id}:${originalDateISO}`
    if (state.paidOccurrenceKeys[key] === true) continue
    const exception = state.exceptions[key]
    if (exception?.skipped) continue
    const dateISO = exception?.overrideDateISO ?? originalDateISO
    occurrences.push({ key, dateISO })
  }

  const past = occurrences
    .filter((item) => {
      const days = daysBetweenISO(todayISO, item.dateISO)
      return days <= 0 && days >= -PAST_WINDOW_DAYS
    })
    .sort((a, b) => b.dateISO.localeCompare(a.dateISO))

  if (past.length > 0) return past[0]!

  const future = occurrences
    .filter((item) => {
      const days = daysBetweenISO(todayISO, item.dateISO)
      return days > 0 && days <= FUTURE_WINDOW_DAYS
    })
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO))

  return future[0] ?? null
}

interface RuleMatch {
  rule: MovementRule
  score: number
}

export function matchRule(draft: MovementDraft, rules: readonly MovementRule[]): RuleMatch | null {
  if (!draft.title) return null
  let best: RuleMatch | null = null

  for (const rule of rules) {
    if (!rule.active || rule.kind !== draft.kind) continue
    // A different explicit amount is a new movement, not the scheduled bill.
    // Without an amount, the title match is enough to offer "mark as paid".
    if (draft.amount !== undefined && draft.amount !== rule.amount) continue
    const overlap = titleOverlap(draft.title, rule.title)
    if (overlap < RULE_MATCH_THRESHOLD) continue

    let score = overlap * 0.65
    if (draft.amount !== undefined && draft.amount === rule.amount) score += 0.25
    if (
      draft.category &&
      rule.category &&
      normalizeText(draft.category).text === normalizeText(rule.category).text
    ) {
      score += 0.1
    }

    if (score >= RULE_MATCH_THRESHOLD && (!best || score > best.score)) {
      best = { rule, score }
    }
  }

  return best
}

function inferCategoryFromHistory(draft: MovementDraft, state: FinancialState): string | undefined {
  if (draft.category) return undefined
  const title = draft.title?.trim()
  if (!title) return undefined

  const exact = state.rules.find(
    (rule) => rule.active && rule.category && sameTitle(rule.title, title),
  )
  if (exact?.category) return exact.category

  const words = new Set(normalizeWords(title))
  if (words.size === 0) return undefined

  const counts = new Map<string, number>()
  for (const rule of state.rules) {
    if (!rule.active || !rule.category) continue
    const shared = normalizeWords(rule.title).some((token) => words.has(token))
    if (!shared) continue
    counts.set(rule.category, (counts.get(rule.category) ?? 0) + 1)
  }

  let winner: string | undefined
  let winnerCount = 0
  for (const [category, count] of counts) {
    if (count > winnerCount) {
      winner = category
      winnerCount = count
    }
  }
  return winner
}

function findDuplicate(draft: MovementDraft, state: FinancialState): MovementRule | undefined {
  const title = draft.title?.trim()
  if (!title || draft.amount === undefined || !draft.startDateISO) return undefined
  return state.rules.find(
    (rule) =>
      rule.active &&
      rule.kind === draft.kind &&
      rule.amount === draft.amount &&
      rule.startDateISO === draft.startDateISO &&
      sameTitle(rule.title, title),
  )
}

function draftFromRule(rule: MovementRule): MovementDraft {
  return {
    kind: rule.kind,
    title: rule.title,
    amount: rule.amount,
    frequency: rule.frequency,
    startDateISO: rule.startDateISO,
    ...(rule.dayOfMonth !== undefined ? { dayOfMonth: rule.dayOfMonth } : {}),
    category: rule.category,
    pocketId: rule.pocketId,
    provenance: {
      kind: 'matched_rule',
      title: 'matched_rule',
      amount: 'matched_rule',
      frequency: 'matched_rule',
      startDate: 'matched_rule',
      category: 'matched_rule',
      pocket: 'matched_rule',
    },
    ambiguousAmount: false,
  }
}

function markPaidCandidate(
  base: DraftCandidate,
  match: RuleMatch,
  occurrence: Occurrence,
  todayISO: string,
): MarkPaidCandidate {
  const dateLabel =
    occurrence.dateISO === todayISO ? 'hoy' : formatSpanishDate(occurrence.dateISO, 'short')
  return {
    id: `${base.id}-paid`,
    intent: 'mark_paid',
    draft: draftFromRule(match.rule),
    label: `Marcar pagado · ${match.rule.title} · ${formatCOP(match.rule.amount)} · ${dateLabel}`,
    score: Math.min(1, Math.max(base.score, 0.7) + 0.2),
    missing: [],
    ruleId: match.rule.id,
    ruleTitle: match.rule.title,
    occurrenceKey: occurrence.key,
    occurrenceDateISO: occurrence.dateISO,
  }
}

/**
 * Enriches parser candidates with the user's existing rules: promotes
 * "mark as paid" over creating a duplicate, infers categories from history and
 * warns about exact duplicates.
 */
export function resolveCandidates(
  candidates: readonly DraftCandidate[],
  context: ResolveContext,
): ChatCandidate[] {
  const resolved: ChatCandidate[] = []

  for (const candidate of candidates) {
    const inferredCategory = inferCategoryFromHistory(candidate.draft, context.state)
    const draft: MovementDraft = inferredCategory
      ? {
          ...candidate.draft,
          category: inferredCategory,
          provenance: { ...candidate.draft.provenance, category: 'history' },
        }
      : candidate.draft

    const match = matchRule(draft, context.state.rules)
    if (match) {
      const occurrence = findNearestOccurrence(match.rule, context.state, context.todayISO)
      if (occurrence) {
        resolved.push(markPaidCandidate(candidate, match, occurrence, context.todayISO))
      }
    }

    const duplicate = findDuplicate(draft, context.state)
    const margin = duplicate ? 0.15 : 0
    const warnings = [
      candidate.warning,
      duplicate ? `Ya existe «${duplicate.title}» con ese monto y fecha.` : undefined,
    ].filter((item): item is string => Boolean(item))
    resolved.push({
      ...candidate,
      draft,
      score: Math.max(0, candidate.score - margin),
      ...(warnings.length > 0 ? { warning: warnings.join(' ') } : {}),
    })
  }

  const seen = new Set<string>()
  return resolved
    .filter((candidate) => {
      const key =
        candidate.intent === 'mark_paid'
          ? `paid|${candidate.ruleId}|${candidate.occurrenceKey}`
          : [
              'create',
              candidate.draft.kind,
              candidate.draft.amount ?? '',
              candidate.draft.frequency,
              candidate.draft.startDateISO ?? '',
              candidate.draft.title ?? '',
              candidate.draft.category ?? '',
              candidate.draft.pocketId,
            ].join('|')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => b.score - a.score)
}
