import { captureHistory } from '../captureHistory'
import { addDaysISO, daysBetweenISO, formatCOP, formatSpanishDate } from '../format'
import { summarizeOccurrencePayments } from '../occurrencePayment'
import { alreadyRecorded } from '../paymentDuplicates'
import { ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { FinancialState, MovementRule } from '../types'
import { vehiclePaymentSource } from '../vehicleGoalActions'
import { findCategories } from './lexicon'
import { normalizeText, tokenizeNormalized } from './normalize'
import type { ChatCandidate, DraftCandidate, MarkPaidCandidate, MovementDraft } from './types'
import { EXECUTION_SCORE_THRESHOLD } from './types'

const RULE_MATCH_THRESHOLD = 0.6
const PAST_WINDOW_DAYS = 31
const FUTURE_WINDOW_DAYS = 15
// Occurrences are generated over a wider span than the search windows above
// so an exception override near the window edge still resolves, without
// materializing a full year of schedule per rule.
const GENERATION_PAST_DAYS = 120
const GENERATION_FUTURE_DAYS = 90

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
  /**
   * True when the raw phrase was a question ("pagué el arriendo?"). A
   * question must never promote a "mark as paid" candidate. parse.ts already
   * withholds candidates for questions; direct callers can pass this too.
   */
  isQuestion?: boolean
}

function wordsFromNormalizedText(text: string): string[] {
  return tokenizeNormalized(text)
    .map((token) => token.text)
    .filter((token) => token.length > 2 && !TITLE_STOPWORDS.has(token))
}

function normalizeWords(value: string): string[] {
  return wordsFromNormalizedText(normalizeText(value).text)
}

interface NormalizedRuleTitle {
  title: string
  category: string
  text: string
  categoryText: string
  words: ReadonlySet<string>
}

/**
 * Normalized rule titles/categories are reused across candidates and
 * keystrokes. Keyed by the rule object; the raw title/category are part of
 * the entry so an in-place mutation simply rebuilds it.
 */
const normalizedRuleTitleCache = new WeakMap<MovementRule, NormalizedRuleTitle>()

function normalizedRuleTitle(rule: MovementRule): NormalizedRuleTitle {
  const cached = normalizedRuleTitleCache.get(rule)
  if (cached !== undefined && cached.title === rule.title && cached.category === rule.category) {
    return cached
  }
  const text = normalizeText(rule.title).text
  const entry: NormalizedRuleTitle = {
    title: rule.title,
    category: rule.category,
    text,
    categoryText: normalizeText(rule.category).text,
    words: new Set(wordsFromNormalizedText(text)),
  }
  normalizedRuleTitleCache.set(rule, entry)
  return entry
}

/**
 * Containment-style overlap: "arriendo" vs "arriendo apartamento" counts as a
 * strong match, while a shared generic token does not dominate a longer title.
 */
function titleOverlapWords(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) {
    if (right.has(token)) shared += 1
  }
  return shared / Math.min(left.size, right.size)
}

function ruleDatesAround(rule: MovementRule, todayISO: string): string[] {
  // Sharing the schedule keeps weekly, biweekly, monthly and semiannual rules
  // on the same calendar; findNearestOccurrence only keeps [-31, +15] days.
  return ruleOccurrenceDatesBetween(
    rule,
    addDaysISO(todayISO, -GENERATION_PAST_DAYS),
    addDaysISO(todayISO, GENERATION_FUTURE_DAYS),
  )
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
  // Single pass tracking the closest past and future candidates; ISO dates
  // compare correctly as strings, and strict comparisons keep the first
  // occurrence when two share the same effective date.
  let bestPast: Occurrence | undefined
  let bestFuture: Occurrence | undefined
  for (const originalDateISO of ruleDatesAround(rule, todayISO)) {
    const key = `${rule.id}:${originalDateISO}`
    if (state.paidOccurrenceKeys[key] === true) continue
    const exception = state.exceptions[key]
    if (exception?.skipped) continue
    const dateISO =
      state.paidOccurrenceSnapshots?.[key]?.remainingExpectedDateISO ??
      exception?.overrideDateISO ??
      originalDateISO
    const days = daysBetweenISO(todayISO, dateISO)
    if (days <= 0 && days >= -PAST_WINDOW_DAYS) {
      if (bestPast === undefined || dateISO > bestPast.dateISO) {
        bestPast = { key, dateISO }
      }
    } else if (days > 0 && days <= FUTURE_WINDOW_DAYS) {
      if (bestFuture === undefined || dateISO < bestFuture.dateISO) {
        bestFuture = { key, dateISO }
      }
    }
  }
  return bestPast ?? bestFuture ?? null
}

interface RuleMatch {
  rule: MovementRule
  score: number
  occurrence?: Occurrence
}

export function matchRule(
  draft: MovementDraft,
  rules: readonly MovementRule[],
  context?: ResolveContext,
): RuleMatch | null {
  if (!draft.title) return null
  const draftWords = new Set(normalizeWords(draft.title))
  const draftCategoryText = draft.category ? normalizeText(draft.category).text : undefined
  let best: RuleMatch | null = null

  for (let rule of rules) {
    if (!rule.active || rule.kind !== draft.kind) continue
    const ruleTitle = normalizedRuleTitle(rule)
    const overlap = titleOverlapWords(draftWords, ruleTitle.words)
    if (overlap < RULE_MATCH_THRESHOLD) continue
    let occurrence: Occurrence | undefined
    if (context) {
      const { state, todayISO } = context
      const found = findNearestOccurrence(rule, state, todayISO)
      if (!found) continue
      occurrence = found
      const snapshot = state.paidOccurrenceSnapshots?.[found.key]
      const exception = state.exceptions[found.key]
      const source = vehiclePaymentSource(state, found.key, rule.amount)
      if (snapshot || exception || source) {
        const remaining = summarizeOccurrencePayments(state, found.key).remainingAmount
        rule = {
          ...rule,
          title: snapshot?.title ?? exception?.overrideTitle ?? rule.title,
          amount:
            remaining === undefined
              ? (exception?.overrideAmount ?? rule.amount)
              : Math.abs(remaining),
          pocketId: snapshot?.pocketId ?? source?.pocketId ?? rule.pocketId,
          category: snapshot?.category ?? rule.category,
        }
      }
    }
    // A different explicit amount is a new movement, not the scheduled bill.
    // Without an amount, the title match is enough to offer "mark as paid".
    if (draft.amount !== undefined && draft.amount !== rule.amount) continue
    let score = overlap * 0.65
    if (draft.amount !== undefined && draft.amount === rule.amount) score += 0.25
    if (
      draftCategoryText !== undefined &&
      rule.category &&
      draftCategoryText === ruleTitle.categoryText
    ) {
      score += 0.1
    }

    if (score >= RULE_MATCH_THRESHOLD && (!best || score > best.score)) {
      best = { rule, score, occurrence }
    }
  }

  return best
}

function inferCategoryFromHistory(
  draft: MovementDraft,
  state: FinancialState,
  exactOnly = false,
): string | undefined {
  if (draft.category) return undefined
  const title = draft.title?.trim()
  if (!title) return undefined

  const titleText = normalizeText(title).text
  if (exactOnly) {
    const categories = new Set(
      state.rules
        .filter(
          (rule) =>
            rule.active &&
            rule.kind === draft.kind &&
            rule.category &&
            normalizedRuleTitle(rule).text === titleText,
        )
        .map((rule) => rule.category),
    )
    return categories.size === 1 ? categories.values().next().value : undefined
  }
  const exact = state.rules.find(
    (rule) => rule.active && rule.category && normalizedRuleTitle(rule).text === titleText,
  )
  if (exact?.category) return exact.category

  const words = new Set(normalizeWords(title))
  if (words.size === 0) return undefined

  const counts = new Map<string, number>()
  for (const rule of state.rules) {
    if (!rule.active || !rule.category) continue
    let shared = false
    for (const token of normalizedRuleTitle(rule).words) {
      if (words.has(token)) {
        shared = true
        break
      }
    }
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
  const titleText = normalizeText(title).text
  const titleWords = new Set(normalizeWords(title))
  return state.rules.find((rule) => {
    if (!rule.active || rule.kind !== draft.kind || rule.amount !== draft.amount) return false
    const ruleTitle = normalizedRuleTitle(rule)
    if (
      rule.startDateISO === draft.startDateISO &&
      ruleTitle.text === titleText &&
      rule.pocketId === draft.pocketId &&
      !state.paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`]
    )
      return true
    if (draft.frequency === 'once' || rule.frequency === 'once') return false
    return (
      ruleTitle.text === titleText ||
      (rule.frequency === draft.frequency &&
        titleOverlapWords(ruleTitle.words, titleWords) >= RULE_MATCH_THRESHOLD)
    )
  })
}

function draftFromRule(rule: MovementRule): MovementDraft {
  return {
    kind: rule.kind,
    title: rule.title,
    amount: rule.amount,
    frequency: rule.frequency,
    startDateISO: rule.startDateISO,
    ...(rule.dayOfMonth !== undefined ? { dayOfMonth: rule.dayOfMonth } : {}),
    ...(rule.semimonthlyDays !== undefined ? { semimonthlyDays: rule.semimonthlyDays } : {}),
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
  const draft = draftFromRule(match.rule)
  if (base.draft.provenance.startDate === 'explicit' && base.draft.startDateISO) {
    draft.startDateISO = base.draft.startDateISO
    draft.provenance.startDate = 'explicit'
  }
  if (base.draft.provenance.pocket === 'explicit') {
    draft.pocketId = base.draft.pocketId
    draft.provenance.pocket = 'explicit'
  }
  // A category alias in the bill's own name is not a request to recategorize it.
  if (
    base.draft.provenance.category === 'explicit' &&
    base.draft.category &&
    !findCategories(normalizeText(match.rule.title).text).some(
      (item) => item.category === base.draft.category,
    )
  ) {
    draft.category = base.draft.category
    draft.provenance.category = 'explicit'
  }
  return {
    id: `${base.id}-paid`,
    intent: 'mark_paid',
    draft,
    label: `Marcar pagado · ${match.rule.title} · ${formatCOP(match.rule.amount)} · ${dateLabel}`,
    // A base draft already below the execution threshold (e.g. capped by a
    // doubt marker in parse.ts) must never be promoted above it.
    score:
      base.score < EXECUTION_SCORE_THRESHOLD
        ? base.score
        : Math.min(1, Math.max(base.score, 0.7) + 0.2),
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
    const input = candidate.draft
    const ordinary =
      input.kind === 'expense' &&
      input.frequency === 'once' &&
      (!input.startDateISO || input.startDateISO <= context.todayISO)
    const hint =
      ordinary && input.title
        ? captureHistory(context.state, context.todayISO).match(input.title)
        : undefined
    let inferredCategory: string | undefined
    if (!input.category && input.provenance.category !== 'explicit') {
      inferredCategory = hint
        ? hint.category
        : inferCategoryFromHistory(input, context.state, ordinary)
    }
    const recordedFor = (pocketId: string) =>
      input.amount && input.startDateISO && input.frequency === 'once'
        ? alreadyRecorded(
            context.state,
            { kind: input.kind, amount: input.amount, title: input.title ?? '', pocketId },
            input.startDateISO,
          )
        : undefined
    const original = recordedFor(input.pocketId)
    const pocketId = !original && input.provenance.pocket === 'default' ? hint?.pocketId : undefined
    const draft: MovementDraft =
      inferredCategory || pocketId
        ? {
            ...candidate.draft,
            category: inferredCategory ?? input.category,
            pocketId: pocketId ?? input.pocketId,
            provenance: {
              ...input.provenance,
              ...(inferredCategory ? { category: 'history' as const } : {}),
              ...(pocketId ? { pocket: 'history' as const } : {}),
            },
          }
        : candidate.draft

    // Promoting "mark as paid" needs a payment verb (explicit kind) or an
    // explicit amount: a bare noun ("arriendo") is a draft/query, not proof
    // a scheduled occurrence was paid. An explicit future date ("el 15",
    // "mañana pago ...") also blocks promotion, as does a question phrase.
    const hasPaymentVerb =
      candidate.draft.provenance?.kind === 'explicit' ||
      candidate.draft.provenance?.kind === 'matched_rule'
    const hasExplicitAmount = candidate.draft.amount !== undefined
    const explicitDate =
      candidate.draft.provenance?.startDate === 'explicit'
        ? candidate.draft.startDateISO
        : undefined
    const explicitFutureDate = explicitDate !== undefined && explicitDate > context.todayISO
    // Doubt-capped drafts (score below the execution threshold) keep their
    // register-only candidate and must never surface an executable mark_paid.
    const belowExecutionThreshold = candidate.score < EXECUTION_SCORE_THRESHOLD
    const canPromote =
      !belowExecutionThreshold &&
      (hasPaymentVerb || hasExplicitAmount) &&
      !explicitFutureDate &&
      context.isQuestion !== true

    const recorded = pocketId && pocketId !== input.pocketId ? recordedFor(pocketId) : original
    const match =
      canPromote && !recorded && !draft.ambiguousAmount
        ? matchRule(draft, context.state.rules, context)
        : null
    if (match) {
      const occurrence = match.occurrence
      // An explicit date before the occurrence it would pay ("arriendo el 15
      // de noviembre" vs the December occurrence) is a different payment, not
      // proof this occurrence was settled. Past relative dates on/after the
      // occurrence ("pagué el arriendo ayer") still promote.
      const explicitBeforeOccurrence =
        explicitDate !== undefined && occurrence !== undefined && explicitDate < occurrence.dateISO
      if (occurrence && !explicitBeforeOccurrence) {
        resolved.push(markPaidCandidate(candidate, match, occurrence, context.todayISO))
      }
    }

    const duplicate = findDuplicate(draft, context.state)
    const margin = duplicate || recorded ? 0.15 : 0
    const duplicateWarning = recorded
      ? `Ya existe «${recorded.title}» con ese monto y fecha.`
      : duplicate
        ? duplicate.frequency !== 'once' &&
          draft.frequency !== 'once' &&
          duplicate.startDateISO !== draft.startDateISO
          ? `Ya existe una regla recurrente «${duplicate.title}» con ese monto.`
          : `Ya existe «${duplicate.title}» con ese monto y fecha.`
        : undefined
    const warnings = [candidate.warning, duplicateWarning].filter((item): item is string =>
      Boolean(item),
    )
    resolved.push({
      ...candidate,
      draft,
      score: Math.max(0, candidate.score - margin),
      ...(recorded ? { duplicateEntryId: recorded.id } : {}),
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
