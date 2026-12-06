import { getLedger } from '../ledger'
import { ruleOccurrenceDatesBetween } from '../ruleSchedule'
import type { FinancialState, MovementRule } from '../types'
import {
  addDaysISO,
  daysBetweenISO,
  frequencyToCadence,
  inferCadence,
  isValidISODate,
  medianNumber,
  nextCadenceDateISO,
  parseISODateSafe,
} from './cadence'
import {
  isEligibleLedgerEntry,
  normalizeRecurrenceTitle,
  type RecurrenceIdentity,
  recurrenceIdentityKey,
  recurrenceKindFromAmount,
  recurrencePocketFromEntry,
  recurrenceTitleOverlap,
  recurrenceTitleSignature,
} from './identity'
import type { RecurrenceEvidence, RecurrenceOccurrence, RecurrencePattern } from './types'

/** Conservative floor: a variable or irregular series must not become a rule. */
export const RECURRENCE_CONFIDENCE_THRESHOLD = 0.7

const RULE_TITLE_OVERLAP_THRESHOLD = 0.6
const AMOUNT_JITTER_RATIO = 0.25
const SIGNATURE_CACHE_LIMIT = 4096

// Recurrence detection runs on every state revision with mostly unchanged
// titles. Signatures are deterministic, so a bounded memo avoids re-folding
// the same ledger titles on every pass.
const TITLE_SIGNATURE_CACHE = new Map<string, string>()
const CATEGORY_SIGNATURE_CACHE = new Map<string, string>()
const ISO_VALID_CACHE = new Map<string, boolean>()

function cachedTitleSignature(value: string): string {
  const cached = TITLE_SIGNATURE_CACHE.get(value)
  if (cached !== undefined) return cached
  if (TITLE_SIGNATURE_CACHE.size >= SIGNATURE_CACHE_LIMIT) TITLE_SIGNATURE_CACHE.clear()
  const signature = recurrenceTitleSignature(value)
  TITLE_SIGNATURE_CACHE.set(value, signature)
  return signature
}

function cachedCategorySignature(value: string): string {
  const cached = CATEGORY_SIGNATURE_CACHE.get(value)
  if (cached !== undefined) return cached
  if (CATEGORY_SIGNATURE_CACHE.size >= SIGNATURE_CACHE_LIMIT) CATEGORY_SIGNATURE_CACHE.clear()
  const signature = normalizeRecurrenceTitle(value)
  CATEGORY_SIGNATURE_CACHE.set(value, signature)
  return signature
}

function cachedIsValidISO(value: string): boolean {
  const cached = ISO_VALID_CACHE.get(value)
  if (cached !== undefined) return cached
  if (ISO_VALID_CACHE.size >= SIGNATURE_CACHE_LIMIT) ISO_VALID_CACHE.clear()
  const valid = isValidISODate(value)
  ISO_VALID_CACHE.set(value, valid)
  return valid
}

interface OccurrenceGroup {
  identity: RecurrenceIdentity
  byDate: Map<string, RecurrenceOccurrence>
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function collectGroups(state: FinancialState): Map<string, OccurrenceGroup> {
  const debtIds = new Set((state.debts ?? []).map((debt) => debt.id))
  const groups = new Map<string, OccurrenceGroup>()

  for (const entry of getLedger(state)) {
    if (!isEligibleLedgerEntry(entry, debtIds)) continue
    if (!cachedIsValidISO(entry.effectiveDateISO)) continue

    const absoluteAmount = Math.abs(entry.amount)
    if (!Number.isFinite(absoluteAmount) || absoluteAmount <= 0) continue

    const title = typeof entry.title === 'string' ? entry.title.trim() : ''
    const category = typeof entry.category === 'string' ? entry.category.trim() : ''
    const displayTitle = title || category
    if (displayTitle === '') continue

    const kind = recurrenceKindFromAmount(entry.amount)
    const pocketId = recurrencePocketFromEntry(entry)
    // Mirrors recurrenceIdentityKey without re-normalizing repeated titles.
    const key = [
      kind,
      pocketId,
      cachedTitleSignature(displayTitle) || 'sin-titulo',
      cachedCategorySignature(category),
    ].join('|')

    let group = groups.get(key)
    if (group === undefined) {
      group = { identity: { title: displayTitle, kind, category, pocketId }, byDate: new Map() }
      groups.set(key, group)
    }

    // Same-day duplicates are collapsed to the first recorded entry so a
    // double tap cannot inflate the series or create two slots.
    if (group.byDate.has(entry.effectiveDateISO)) continue

    const occurrence: RecurrenceOccurrence = {
      dateISO: entry.effectiveDateISO,
      amount: Math.round(absoluteAmount),
      title: displayTitle,
      category,
      pocketId,
      ledgerEntryId: entry.id,
    }
    if (entry.sourceId !== undefined && entry.sourceId !== '') {
      occurrence.sourceId = entry.sourceId
    }
    group.byDate.set(entry.effectiveDateISO, occurrence)
  }

  return groups
}

function ruleCoverageCadence(frequency: MovementRule['frequency']) {
  return frequency === 'monthly_buffer' ? 'monthly' : frequencyToCadence(frequency)
}

function ruleCoversPattern(rule: MovementRule, pattern: RecurrencePattern): boolean {
  if (!rule.active || rule.kind !== pattern.kind) return false
  if (recurrenceTitleOverlap(rule.title, pattern.title) < RULE_TITLE_OVERLAP_THRESHOLD) {
    return false
  }

  if (ruleCoverageCadence(rule.frequency) !== pattern.cadence) return false

  const tolerance = pattern.cadence === 'weekly' || pattern.cadence === 'biweekly' ? 1 : 3
  // A rule created after the first historical payments still owns the series
  // going forward; only occurrences on/after its start need to line up.
  const relevantOccurrences = pattern.occurrences.filter(
    (occurrence) => occurrence.dateISO >= rule.startDateISO,
  )
  if (relevantOccurrences.length === 0) {
    return rule.startDateISO >= pattern.evidence.lastDateISO
  }

  const startISO = addDaysISO(relevantOccurrences[0]!.dateISO, -tolerance)
  const endISO = addDaysISO(pattern.evidence.lastDateISO, tolerance)
  if (startISO === null || endISO === null) return false

  let ruleDates: string[]
  try {
    ruleDates = ruleOccurrenceDatesBetween(rule, startISO, endISO)
  } catch {
    return false
  }
  if (ruleDates.length === 0) return false

  // Reusing the frozen rule calendar checks day-of-month and weekday parity,
  // while the jitter window absorbs the same drift the detector accepted.
  return relevantOccurrences.every((occurrence) =>
    ruleDates.some((dateISO) => {
      const gap = daysBetweenISO(dateISO, occurrence.dateISO)
      return gap !== null && Math.abs(gap) <= tolerance
    }),
  )
}

function buildEvidence(
  occurrences: readonly RecurrenceOccurrence[],
  fit: ReturnType<typeof inferCadence>,
  amountStability: number,
): RecurrenceEvidence | null {
  if (fit === null || occurrences.length === 0) return null
  const first = occurrences[0]!
  const last = occurrences[occurrences.length - 1]!
  return {
    count: occurrences.length,
    firstDateISO: first.dateISO,
    lastDateISO: last.dateISO,
    medianGapDays: fit.medianGapDays,
    amountStability: round3(amountStability),
    regularity: round3(fit.regularity),
    coverage: round3(fit.coverage),
  }
}

/**
 * Detects repeatable series from real ledger history only. Covered patterns are
 * returned with `coveredByRuleId` set; filtering is the provider's job.
 */
export function detectRecurrencePatterns(
  state: FinancialState,
  todayISO: string,
): RecurrencePattern[] {
  const groups = collectGroups(state)
  const validToday = typeof todayISO === 'string' && isValidISODate(todayISO)
  const rules = [...(state.rules ?? [])].sort((left, right) => left.id.localeCompare(right.id))
  const patterns: RecurrencePattern[] = []

  for (const group of groups.values()) {
    const values = [...group.byDate.values()]
    if (values.length < 3) continue

    // Ledgers are append-only in effective-date order most of the time, so a
    // sortedness check avoids re-sorting every series.
    let alreadySorted = true
    for (let index = 1; index < values.length; index += 1) {
      if (values[index - 1]!.dateISO > values[index]!.dateISO) {
        alreadySorted = false
        break
      }
    }
    const occurrences = alreadySorted
      ? values
      : values.sort((left, right) => left.dateISO.localeCompare(right.dateISO))

    const dates: string[] = []
    const amounts: number[] = []
    let amountMin = Number.POSITIVE_INFINITY
    let amountMax = Number.NEGATIVE_INFINITY
    for (const occurrence of occurrences) {
      dates.push(occurrence.dateISO)
      amounts.push(occurrence.amount)
      if (occurrence.amount < amountMin) amountMin = occurrence.amount
      if (occurrence.amount > amountMax) amountMax = occurrence.amount
    }

    const fit = inferCadence(dates)
    if (fit === null) continue

    const amount = Math.round(medianNumber(amounts))
    if (!Number.isFinite(amount) || amount <= 0) continue

    const roundedAmountMin = Math.round(amountMin)
    const roundedAmountMax = Math.round(amountMax)
    const deviations = amounts.map((value) => Math.abs(value - amount))
    const relativeSpread = medianNumber(deviations) / amount
    const amountStability = clamp01(1 - relativeSpread / AMOUNT_JITTER_RATIO)
    const countScore = clamp01((occurrences.length - 2) / 3)

    const baseConfidence =
      fit.regularity * 0.3 + amountStability * 0.3 + fit.coverage * 0.2 + countScore * 0.2
    const confidence = clamp01(baseConfidence * (0.7 + amountStability * 0.3))
    if (confidence < RECURRENCE_CONFIDENCE_THRESHOLD) continue

    const first = occurrences[0]!
    const last = occurrences[occurrences.length - 1]!
    const parsedLast = parseISODateSafe(last.dateISO)
    const anchorDay = fit.anchorDay ?? parsedLast?.day ?? 1
    const nextExpectedISO = nextCadenceDateISO({
      cadence: fit.cadence,
      firstDateISO: first.dateISO,
      lastDateISO: last.dateISO,
      todayISO: validToday ? todayISO : last.dateISO,
      anchorDay,
    })
    if (nextExpectedISO === undefined) continue

    const identity: RecurrenceIdentity = {
      title: last.title,
      kind: group.identity.kind,
      category: last.category,
      pocketId: group.identity.pocketId,
    }
    const evidence = buildEvidence(occurrences, fit, amountStability)
    if (evidence === null) continue

    const pattern: RecurrencePattern = {
      key: `${recurrenceIdentityKey(identity)}|${fit.cadence}`,
      title: last.title,
      kind: group.identity.kind,
      category: last.category,
      pocketId: group.identity.pocketId,
      cadence: fit.cadence,
      amount,
      amountMin: roundedAmountMin,
      amountMax: roundedAmountMax,
      occurrences,
      confidence: round3(confidence),
      nextExpectedISO,
      evidence,
    }

    // A recurring rule owns every occurrence it paid, even if its title was
    // edited later. The source id is stronger evidence than title overlap.
    const sourceRuleIds = new Set(
      pattern.occurrences
        .map((occurrence) => occurrence.sourceId)
        .filter((sourceId): sourceId is string => sourceId !== undefined && sourceId !== ''),
    )
    const sourceRule =
      sourceRuleIds.size === 1
        ? rules.find((rule) => rule.active && sourceRuleIds.has(rule.id))
        : undefined
    const coveringRule = sourceRule ?? rules.find((rule) => ruleCoversPattern(rule, pattern))
    if (coveringRule !== undefined) pattern.coveredByRuleId = coveringRule.id

    patterns.push(pattern)
  }

  return patterns.sort((left, right) => {
    if (right.confidence !== left.confidence) return right.confidence - left.confidence
    return left.key.localeCompare(right.key)
  })
}
