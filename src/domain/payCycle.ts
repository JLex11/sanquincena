import { addDaysISO, clampDayOfMonth, daysBetweenISO } from './format'
import { semimonthlyDaysFor } from './frequency'
import { nextRuleOccurrence } from './ruleSchedule'
import type { FinancialState, MovementRule } from './types'

/**
 * How confident the app is about the user's pay cycle. A detected salary rule
 * is preferred; manual days come from onboarding when no rule exists yet; the
 * estimated fallback keeps every surface functional before setup finishes.
 */
export type PayCycleSource = 'detected' | 'manual' | 'estimated'

export interface ResolvedPayCycle {
  source: PayCycleSource
  /** Days of the month used by the cycle. Empty for weekly/biweekly rules. */
  days: number[]
  nextPaydayISO: string
  previousPaydayISO: string
  daysUntilNextPayday: number
  /** Next paydays used by goals and the "próximos pagos" list. */
  upcomingPaydaysISO: string[]
  /** Previous paydays, most recent first. Used by the payday closing. */
  previousPaydaysISO: string[]
  /** Scheduled boundaries, including future paydays already paid in advance. */
  calendarPaydaysISO?: readonly string[]
  ruleId?: string
}

/** Spending history changes on the scheduled date, independently of when
 * income affects cash. Ranges are inclusive, closing keys keep the exclusive boundary. */
export function payPeriods(cycle: ResolvedPayCycle, todayISO: string) {
  const calendar = cycle.calendarPaydaysISO ?? cycle.upcomingPaydaysISO
  const paydayToday = calendar[0] === todayISO || cycle.nextPaydayISO === todayISO
  const start = paydayToday ? todayISO : cycle.previousPaydaysISO[0]
  const next = calendar.find((day) => day > todayISO)
  const previousStart = cycle.previousPaydaysISO.find((day) => start && day < start)
  const known = cycle.source !== 'estimated' && start !== undefined && start <= todayISO
  const current = known ? { startISO: start, endISO: todayISO } : undefined
  const previous =
    known && previousStart ? { startISO: previousStart, endISO: addDaysISO(start, -1) } : undefined
  return {
    current,
    previous,
    periodKey: previous ? `${previous.startISO}:${start}` : null,
    currentEndISO: known && next ? addDaysISO(next, -1) : undefined,
  }
}

export interface PayCycleCopy {
  /** Noun for the current cycle: two paydays are a quincena, one is a month. */
  noun: 'quincena' | 'mes' | 'ciclo'
  /** "esta quincena" / "este mes" / "este ciclo", ready for reminders and closings. */
  demonstrative: 'esta quincena' | 'este mes' | 'este ciclo'
}

/** User-facing copy for the resolved cycle, without assuming a biweekly pay. */
export function payCycleCopy(cycle: Pick<ResolvedPayCycle, 'days'>): PayCycleCopy {
  const dayCount = new Set(cycle.days).size
  if (dayCount === 2) {
    return { noun: 'quincena', demonstrative: 'esta quincena' }
  }
  if (dayCount === 1) {
    return { noun: 'mes', demonstrative: 'este mes' }
  }
  return { noun: 'ciclo', demonstrative: 'este ciclo' }
}

export const MAX_UPCOMING_PAYDAYS = 260

export function previousCycleLabel(cycle: Pick<ResolvedPayCycle, 'days'>) {
  return payCycleCopy(cycle).noun === 'quincena' ? 'la quincena anterior' : 'el ciclo anterior'
}
const SALARY_RE = /salario|sueldo|n[oó]mina|quincena|pago/i

interface DateParts {
  year: number
  month: number
  day: number
}

function parseISODate(dateISO: string): DateParts {
  const [year, month, day] = dateISO.split('-').map(Number)
  return { year: year!, month: month!, day: day! }
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 }
}

/** Same day in the previous month, clamped to that month's last day. */
function previousMonthDay(dateISO: string, day: number): string {
  const { year, month } = parseISODate(dateISO)
  const shifted = shiftMonth(year, month, -1)
  return clampDayOfMonth(shifted.year, shifted.month, day)
}

function uniqueDays(days: readonly number[] | undefined): number[] {
  if (days === undefined) return []
  const valid = days
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 31)
    .map((day) => Math.trunc(day))
  return Array.from(new Set(valid)).sort((a, b) => a - b)
}

function monthDatesForDays(safeDays: readonly number[], year: number, month: number): string[] {
  const dates = safeDays.map((day) => clampDayOfMonth(year, month, day))
  dates.sort()
  return dates
}

function datesForDays(days: readonly number[], todayISO: string, direction: 1 | -1): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  // Only the current month and its immediate neighbour can hold the nearest
  // payday in each direction, so there is no need to build ±3 months first.
  const deltas = direction === 1 ? [0, 1] : [0, -1]
  for (const delta of deltas) {
    const shifted = shiftMonth(year, month, delta)
    const dates = monthDatesForDays(safeDays, shifted.year, shifted.month)
    if (direction === 1) {
      const next = dates.find((dateISO) => dateISO >= todayISO)
      if (next !== undefined) return [next]
    } else {
      for (let index = dates.length - 1; index >= 0; index -= 1) {
        if (dates[index]! < todayISO) return [dates[index]!]
      }
    }
  }
  return []
}

function previousForDaysList(days: readonly number[], todayISO: string, minISO?: string): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  // Walk months backwards collecting most-recent-first, stopping at the cap
  // (and at minISO) instead of building, deduplicating and sorting ~62 months.
  const result: string[] = []
  const seen = new Set<string>()
  for (let delta = 0; delta >= -60; delta--) {
    const shifted = shiftMonth(year, month, delta)
    for (let index = safeDays.length - 1; index >= 0; index -= 1) {
      const dateISO = clampDayOfMonth(shifted.year, shifted.month, safeDays[index]!)
      if (dateISO >= todayISO) continue
      if (minISO !== undefined && dateISO < minISO) continue
      if (seen.has(dateISO)) continue
      seen.add(dateISO)
      result.push(dateISO)
      if (result.length >= MAX_UPCOMING_PAYDAYS) return result
    }
    if (minISO !== undefined && clampDayOfMonth(shifted.year, shifted.month, 31) < minISO) {
      break
    }
  }
  return result
}

function upcomingForDays(days: readonly number[], todayISO: string, maxISO?: string): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  // Walk months forwards collecting soonest-first, stopping at the cap (and
  // at maxISO) instead of building and sorting the whole 61-month window.
  const result: string[] = []
  const seen = new Set<string>()
  for (let delta = 0; delta <= 60; delta++) {
    const shifted = shiftMonth(year, month, delta)
    if (maxISO !== undefined && clampDayOfMonth(shifted.year, shifted.month, 1) > maxISO) {
      break
    }
    for (const day of safeDays) {
      const dateISO = clampDayOfMonth(shifted.year, shifted.month, day)
      if (dateISO < todayISO) continue
      if (maxISO !== undefined && dateISO > maxISO) continue
      if (seen.has(dateISO)) continue
      seen.add(dateISO)
      result.push(dateISO)
      if (result.length >= MAX_UPCOMING_PAYDAYS) return result
    }
  }
  return result
}

function salaryRuleScore(rule: MovementRule): number {
  let score = 0
  if (SALARY_RE.test(rule.title)) score += 4
  if (rule.category.toLowerCase() === 'ingresos') score += 2
  if (rule.frequency === 'semimonthly') score += 2
  if (rule.frequency === 'monthly') score += 1
  return score
}

/** The most salary-like active income rule, preferring the largest amount. */
export function detectSalaryRule(state: {
  rules: readonly MovementRule[]
}): MovementRule | undefined {
  const candidates = state.rules.filter(
    (rule) =>
      rule.active &&
      rule.kind === 'income' &&
      (rule.frequency === 'semimonthly' ||
        rule.frequency === 'monthly' ||
        rule.frequency === 'weekly' ||
        rule.frequency === 'biweekly'),
  )
  if (candidates.length === 0) return undefined
  return [...candidates].sort((a, b) => {
    const scoreDiff = salaryRuleScore(b) - salaryRuleScore(a)
    if (scoreDiff !== 0) return scoreDiff
    return b.amount - a.amount
  })[0]
}

function resolveFromRule(rule: MovementRule, todayISO: string): ResolvedPayCycle | undefined {
  const next = nextRuleOccurrence(rule, todayISO)
  if (next === undefined) return undefined

  if (rule.frequency === 'weekly' || rule.frequency === 'biweekly') {
    const step = rule.frequency === 'weekly' ? 7 : 14
    const upcoming: string[] = []
    let cursor = next
    for (let i = 0; i < MAX_UPCOMING_PAYDAYS; i++) {
      if (rule.endDateISO && cursor > rule.endDateISO) break
      upcoming.push(cursor)
      cursor = addDaysISO(cursor, step)
    }
    const previous: string[] = []
    let previousCursor = addDaysISO(next, -step)
    for (let i = 0; i < MAX_UPCOMING_PAYDAYS; i++) {
      if (previousCursor < rule.startDateISO || previousCursor >= todayISO) break
      previous.push(previousCursor)
      previousCursor = addDaysISO(previousCursor, -step)
    }
    return {
      source: 'detected',
      days: [],
      nextPaydayISO: next,
      previousPaydayISO: previous[0] ?? addDaysISO(next, -step),
      daysUntilNextPayday: Math.max(0, daysBetweenISO(todayISO, next)),
      upcomingPaydaysISO: upcoming,
      previousPaydaysISO: previous,
      ruleId: rule.id,
    }
  }

  const days =
    rule.frequency === 'semimonthly'
      ? semimonthlyDaysFor(rule)
      : [rule.dayOfMonth ?? parseISODate(rule.startDateISO).day]
  // The rule calendar is authoritative: it respects startDateISO/endDateISO,
  // while the day list only describes the cadence.
  const nextPaydayISO = next
  const previousForDays = datesForDays(days, todayISO, -1)[0]
  const fallbackPreviousPayday =
    rule.frequency === 'monthly'
      ? previousMonthDay(nextPaydayISO, days[0]!)
      : addDaysISO(nextPaydayISO, -15)
  const previousPaydayISO =
    previousForDays !== undefined && previousForDays >= rule.startDateISO
      ? previousForDays
      : fallbackPreviousPayday
  return {
    source: 'detected',
    days,
    nextPaydayISO,
    previousPaydayISO,
    daysUntilNextPayday: Math.max(0, daysBetweenISO(todayISO, nextPaydayISO)),
    upcomingPaydaysISO: upcomingForDays(days, todayISO, rule.endDateISO).filter(
      (dateISO) => dateISO >= rule.startDateISO,
    ),
    previousPaydaysISO: previousForDaysList(days, todayISO, rule.startDateISO),
    ruleId: rule.id,
  }
}

/**
 * Resolves the next and previous payday without storing a second financial
 * model: a salary rule wins, then the days chosen in onboarding, then the 30th.
 */
export function resolvePayCycle<T extends { rules: readonly MovementRule[] }>(
  state: T,
  manualDays: readonly number[] | undefined,
  todayISO: string,
): ResolvedPayCycle {
  const rule = detectSalaryRule(state)
  let fromISO = todayISO
  if (rule !== undefined) {
    const detected = resolveFromRule(rule, todayISO)
    if (detected !== undefined) {
      const snapshot: Pick<T, 'rules'> &
        Partial<Pick<FinancialState, 'paidOccurrenceKeys' | 'exceptions'>> = state
      if (!detected.upcomingPaydaysISO.length) return detected
      const upcoming = detected.upcomingPaydaysISO.filter((date) => {
        const key = `${rule.id}:${date}`
        return !snapshot.paidOccurrenceKeys?.[key] && !snapshot.exceptions?.[key]?.skipped
      })
      // A prepaid salary stops funding the forecast, but its calendar boundary
      // only moves into closing history when that date actually arrives.
      if (detected.nextPaydayISO === todayISO && upcoming[0] !== todayISO) {
        detected.previousPaydayISO = todayISO
        detected.previousPaydaysISO = [todayISO, ...detected.previousPaydaysISO].slice(
          0,
          MAX_UPCOMING_PAYDAYS,
        )
        fromISO = addDaysISO(todayISO, 1)
      }
      const next = upcoming[0]
      if (next !== undefined) {
        if (upcoming.length !== detected.upcomingPaydaysISO.length)
          detected.calendarPaydaysISO = detected.upcomingPaydaysISO
        detected.upcomingPaydaysISO = upcoming
        detected.nextPaydayISO = next
        detected.daysUntilNextPayday = daysBetweenISO(todayISO, next)
        return detected
      }
    }
  }

  const configuredDays = uniqueDays(manualDays)
  const days = configuredDays.length ? configuredDays : [30]
  const next = datesForDays(days, fromISO, 1)[0] ?? fromISO
  const previous = datesForDays(days, fromISO, -1)[0] ?? addDaysISO(next, -30)
  return {
    source: configuredDays.length ? 'manual' : 'estimated',
    days,
    nextPaydayISO: next,
    previousPaydayISO: previous,
    daysUntilNextPayday: Math.max(0, daysBetweenISO(todayISO, next)),
    upcomingPaydaysISO: upcomingForDays(days, fromISO),
    previousPaydaysISO: previousForDaysList(days, fromISO),
  }
}

/** Number of paydays in (afterISO, untilISO]. Used by goals and leftovers. */
export function countPaydaysBetween(
  cycle: ResolvedPayCycle,
  afterISO: string,
  untilISO: string,
): number {
  if (untilISO <= afterISO) return 0
  let count = 0
  for (const dateISO of cycle.upcomingPaydaysISO) {
    if (dateISO > afterISO && dateISO <= untilISO) count += 1
  }
  return count
}
