import { addDaysISO, clampDayOfMonth, daysBetweenISO } from './format'
import { semimonthlyDaysFor } from './frequency'
import type { MovementRule } from './types'

interface ISODateParts {
  year: number
  month: number
  day: number
}

function parseISODate(dateISO: string): ISODateParts {
  const [year, month, day] = dateISO.split('-').map(Number)
  return { year: year!, month: month!, day: day! }
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 }
}

function semiannualMonthsFor(rule: MovementRule, startMonth: number): readonly [number, number] {
  return rule.semiannualMonths ?? [startMonth, ((startMonth + 5) % 12) + 1]
}

function usesDayOfMonth(rule: MovementRule): boolean {
  return (
    rule.frequency === 'monthly' ||
    rule.frequency === 'semiannual' ||
    rule.frequency === 'annual' ||
    rule.frequency === 'monthly_buffer'
  )
}

/** Months a day-anchored rule fires in: annual only its start month. */
function restrictedMonthsFor(
  rule: MovementRule,
  startMonth: number,
): readonly number[] | undefined {
  if (rule.frequency === 'annual') return [startMonth]
  if (rule.frequency === 'semiannual') return semiannualMonthsFor(rule, startMonth)
  return undefined
}

/**
 * Whether a date is a scheduled occurrence of the rule. Weekly and biweekly
 * rules are anchored to the start date, so editing it moves the whole cadence.
 */
export function isRuleOccurrence(rule: MovementRule, dateISO: string): boolean {
  if (dateISO < rule.startDateISO || (rule.endDateISO && dateISO > rule.endDateISO)) {
    return false
  }

  if (rule.frequency === 'once') return dateISO === rule.startDateISO

  if (rule.frequency === 'semimonthly') {
    const date = parseISODate(dateISO)
    return semimonthlyDaysFor(rule).some(
      (day) => clampDayOfMonth(date.year, date.month, day) === dateISO,
    )
  }

  if (rule.frequency === 'weekly' || rule.frequency === 'biweekly') {
    const step = rule.frequency === 'weekly' ? 7 : 14
    return daysBetweenISO(rule.startDateISO, dateISO) % step === 0
  }

  const start = parseISODate(rule.startDateISO)
  const date = parseISODate(dateISO)
  const day = rule.dayOfMonth ?? start.day
  if (dateISO !== clampDayOfMonth(date.year, date.month, day)) return false

  const restrictedMonths = restrictedMonthsFor(rule, start.month)
  if (restrictedMonths !== undefined) {
    return restrictedMonths.includes(date.month)
  }

  return true
}

/**
 * Every occurrence of a rule inside [startISO, endISO], clamped to the rule's
 * own start/end dates. Used by projection, the assistant and recurrence tests
 * so all three agree on the calendar.
 */
export function ruleOccurrenceDatesBetween(
  rule: MovementRule,
  startISO: string,
  endISO: string,
): string[] {
  if (startISO > endISO) return []

  const rangeStart = startISO < rule.startDateISO ? rule.startDateISO : startISO
  const rangeEnd = rule.endDateISO && rule.endDateISO < endISO ? rule.endDateISO : endISO
  if (rangeStart > rangeEnd) return []

  if (rule.frequency === 'once') {
    return rule.startDateISO >= rangeStart && rule.startDateISO <= rangeEnd
      ? [rule.startDateISO]
      : []
  }

  if (rule.frequency === 'semimonthly') {
    const start = parseISODate(rangeStart)
    const end = parseISODate(rangeEnd)
    const days = semimonthlyDaysFor(rule)
    const endMonthIndex = end.year * 12 + (end.month - 1)
    const dates: string[] = []
    let cursor = { year: start.year, month: start.month }

    while (cursor.year * 12 + (cursor.month - 1) <= endMonthIndex) {
      for (const day of days) {
        const candidate = clampDayOfMonth(cursor.year, cursor.month, day)
        if (candidate >= rangeStart && candidate <= rangeEnd && candidate >= rule.startDateISO) {
          dates.push(candidate)
        }
      }
      cursor = addMonths(cursor.year, cursor.month, 1)
    }

    return [...new Set(dates)].sort()
  }

  if (rule.frequency === 'weekly' || rule.frequency === 'biweekly') {
    const step = rule.frequency === 'weekly' ? 7 : 14
    const delta = daysBetweenISO(rule.startDateISO, rangeStart)
    const offset = delta <= 0 ? 0 : Math.ceil(delta / step) * step
    const dates: string[] = []
    let cursor = addDaysISO(rule.startDateISO, offset)
    while (cursor <= rangeEnd) {
      dates.push(cursor)
      cursor = addDaysISO(cursor, step)
    }
    return dates
  }

  const start = parseISODate(rangeStart)
  const end = parseISODate(rangeEnd)
  const ruleStart = parseISODate(rule.startDateISO)
  const day = rule.dayOfMonth ?? ruleStart.day
  const months = restrictedMonthsFor(rule, ruleStart.month)
  const endMonthIndex = end.year * 12 + (end.month - 1)
  const dates: string[] = []
  let cursor = { year: start.year, month: start.month }

  while (cursor.year * 12 + (cursor.month - 1) <= endMonthIndex) {
    if (months === undefined || months.includes(cursor.month)) {
      const candidate = clampDayOfMonth(cursor.year, cursor.month, day)
      if (candidate >= rangeStart && candidate <= rangeEnd && candidate >= rule.startDateISO) {
        dates.push(candidate)
      }
    }
    cursor = addMonths(cursor.year, cursor.month, 1)
  }

  return dates
}

/** First occurrence on or after fromISO, or undefined when the rule ended. */
export function nextRuleOccurrence(rule: MovementRule, fromISO: string): string | undefined {
  if (rule.endDateISO && fromISO > rule.endDateISO) return undefined

  if (rule.frequency === 'once') {
    return rule.startDateISO >= fromISO ? rule.startDateISO : undefined
  }

  if (rule.frequency === 'semimonthly') {
    const from = parseISODate(fromISO)
    const days = semimonthlyDaysFor(rule)

    for (let offset = 0; offset < 24; offset += 1) {
      const month = addMonths(from.year, from.month, offset)
      for (const day of days) {
        const candidate = clampDayOfMonth(month.year, month.month, day)
        if (candidate < rule.startDateISO) continue
        if (candidate < fromISO) continue
        if (rule.endDateISO && candidate > rule.endDateISO) return undefined
        return candidate
      }
    }

    return undefined
  }

  if (rule.frequency === 'weekly' || rule.frequency === 'biweekly') {
    const step = rule.frequency === 'weekly' ? 7 : 14
    if (fromISO <= rule.startDateISO) return rule.startDateISO
    const delta = daysBetweenISO(rule.startDateISO, fromISO)
    const offset = Math.ceil(delta / step) * step
    const candidate = addDaysISO(rule.startDateISO, offset)
    return !rule.endDateISO || candidate <= rule.endDateISO ? candidate : undefined
  }

  const from = parseISODate(fromISO)
  const ruleStart = parseISODate(rule.startDateISO)
  const day = rule.dayOfMonth ?? ruleStart.day
  const months = restrictedMonthsFor(rule, ruleStart.month)

  for (let offset = 0; offset < 24; offset += 1) {
    const month = addMonths(from.year, from.month, offset)
    if (months !== undefined && !months.includes(month.month)) continue
    const candidate = clampDayOfMonth(month.year, month.month, day)
    if (candidate < rule.startDateISO) continue
    if (candidate < fromISO) continue
    if (rule.endDateISO && candidate > rule.endDateISO) return undefined
    return candidate
  }

  return undefined
}

/** True when the frequency repeats; kept as a named predicate for callers. */
export function isRecurringFrequency(rule: MovementRule): boolean {
  return rule.frequency !== 'once'
}

/** Only monthly-shaped rules carry a day-of-month field. */
export function frequencyUsesDayOfMonth(rule: MovementRule): boolean {
  return usesDayOfMonth(rule)
}

/**
 * Resolves a rule's effective COP amount: when `foreignAmount > 0` and a manual
 * `exchangeRate > 0` are present, returns `Math.round(foreignAmount * exchangeRate)`.
 * Otherwise preserves `rule.amount` untouched.
 */
export function resolveRuleCopAmount(
  rule: Pick<MovementRule, 'amount' | 'foreignAmount' | 'foreignCurrency' | 'exchangeRate'>,
): number {
  if (
    typeof rule.foreignAmount === 'number' &&
    Number.isFinite(rule.foreignAmount) &&
    rule.foreignAmount > 0 &&
    typeof rule.exchangeRate === 'number' &&
    Number.isFinite(rule.exchangeRate) &&
    rule.exchangeRate > 0
  ) {
    return Math.round(rule.foreignAmount * rule.exchangeRate)
  }
  return rule.amount
}
