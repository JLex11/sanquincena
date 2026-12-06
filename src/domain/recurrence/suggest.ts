import type { MovementDraft } from '../chat/types'
import type { MovementKind, MovementRule } from '../types'
import { cadenceToFrequency } from './cadence'
import { normalizeRecurrenceTitle, recurrenceTitleOverlap } from './identity'
import type { DraftQuery, RecurrenceMatch, RecurrencePattern } from './types'

const TITLE_MATCH_THRESHOLD = 0.5
const RECURRING_RULE_OVERLAP_THRESHOLD = 0.6
const NEUTRAL_AMOUNT_SCORE = 0.5

/**
 * Whether an active recurring rule already covers this title and kind. Used to
 * suppress "turn into recurring" prompts when the user already has a recurring
 * rule whose scheduled day differs from past ledger entries.
 */
export function hasActiveRecurringRuleMatch(
  rules: readonly MovementRule[],
  query: { title?: string; kind: MovementKind },
): boolean {
  const queryTitle = typeof query.title === 'string' ? query.title.trim() : ''
  if (queryTitle === '') return false
  return rules.some(
    (rule) =>
      rule.active &&
      rule.frequency !== 'once' &&
      rule.kind === query.kind &&
      recurrenceTitleOverlap(rule.title, queryTitle) >= RECURRING_RULE_OVERLAP_THRESHOLD,
  )
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** 1 when the query amount sits on the median; decays over a quarter spread. */
export function amountSimilarity(amount: number | undefined, pattern: RecurrencePattern): number {
  if (amount === undefined || !Number.isFinite(amount)) return NEUTRAL_AMOUNT_SCORE
  if (amount <= 0 || !Number.isFinite(pattern.amount) || pattern.amount <= 0) return 0

  const spread =
    Number.isFinite(pattern.amountMin) && Number.isFinite(pattern.amountMax)
      ? Math.max(0, pattern.amountMax - pattern.amountMin)
      : 0
  const tolerance = Math.max(pattern.amount * 0.25, spread, 1)
  return clamp01(1 - Math.abs(amount - pattern.amount) / tolerance)
}

/**
 * Ranks detected patterns against a partially typed movement. Kind is a hard
 * filter; title dominates, amount breaks ties, category and pocket add a small
 * bonus. An empty question never returns suggestions.
 */
export function matchRecurrencePatterns(
  query: DraftQuery,
  patterns: readonly RecurrencePattern[],
  limit = 3,
): RecurrenceMatch[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0
  if (safeLimit === 0 || query === null || typeof query !== 'object') return []

  const queryTitle = typeof query.title === 'string' ? query.title.trim() : ''
  const queryCategory = typeof query.category === 'string' ? query.category.trim() : ''
  if (queryTitle === '' && queryCategory === '') return []

  const normalizedCategory = normalizeRecurrenceTitle(queryCategory)
  const matches: RecurrenceMatch[] = []

  for (const pattern of patterns) {
    if (pattern === null || typeof pattern !== 'object') continue
    if (pattern.kind !== query.kind) continue
    if (!Number.isFinite(pattern.amount) || pattern.amount <= 0) continue

    const titleScore = queryTitle === '' ? 0 : recurrenceTitleOverlap(queryTitle, pattern.title)
    if (queryTitle !== '' && titleScore < TITLE_MATCH_THRESHOLD) continue

    const categoryScore =
      normalizedCategory !== '' && normalizedCategory === normalizeRecurrenceTitle(pattern.category)
        ? 1
        : 0
    if (queryTitle === '' && categoryScore === 0) continue

    const amountScore = amountSimilarity(query.amount, pattern)
    const pocketScore = query.pocketId !== undefined && query.pocketId === pattern.pocketId ? 1 : 0
    const score = clamp01(
      titleScore * 0.6 + amountScore * 0.25 + categoryScore * 0.1 + pocketScore * 0.05,
    )

    matches.push({
      pattern,
      score: round3(score),
      titleScore: round3(titleScore),
      amountScore: round3(amountScore),
    })
  }

  return matches
    .sort(
      (left, right) =>
        right.score - left.score || left.pattern.key.localeCompare(right.pattern.key),
    )
    .slice(0, safeLimit)
}

/**
 * Turns a detected pattern into the draft the existing form already accepts.
 * The provenance marks every field as history so the UI can say "detectado"
 * without inventing a new slot source.
 */
export function draftFromPattern(pattern: RecurrencePattern, _todayISO: string): MovementDraft {
  const usesDayOfMonth = pattern.cadence === 'monthly' || pattern.cadence === 'semiannual'
  const parsedDay = Number.parseInt(pattern.nextExpectedISO.slice(8, 10), 10)
  const dayOfMonth =
    usesDayOfMonth && Number.isInteger(parsedDay) ? Math.min(Math.max(parsedDay, 1), 31) : undefined
  const amount = Number.isFinite(pattern.amount) ? Math.max(0, Math.round(pattern.amount)) : 0

  return {
    kind: pattern.kind,
    title: pattern.title,
    amount,
    frequency: cadenceToFrequency(pattern.cadence),
    startDateISO: pattern.nextExpectedISO,
    ...(dayOfMonth !== undefined ? { dayOfMonth } : {}),
    category: pattern.category,
    pocketId: pattern.pocketId,
    provenance: {
      kind: 'history',
      title: 'history',
      amount: 'history',
      frequency: 'history',
      startDate: 'history',
      category: 'history',
      pocket: 'history',
    },
    ambiguousAmount: false,
  }
}
