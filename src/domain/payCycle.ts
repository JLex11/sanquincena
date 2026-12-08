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
  ruleId?: string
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

function datesForDays(days: readonly number[], todayISO: string, direction: 1 | -1): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  const dates: string[] = []
  for (let delta = -3; delta <= 3; delta++) {
    const shifted = shiftMonth(year, month, delta)
    for (const day of safeDays) {
      dates.push(clampDayOfMonth(shifted.year, shifted.month, day))
    }
  }
  dates.sort()
  if (direction === 1) {
    const next = dates.find((dateISO) => dateISO >= todayISO)
    return next !== undefined ? [next] : []
  }
  const previous = [...dates].reverse().find((dateISO) => dateISO < todayISO)
  return previous !== undefined ? [previous] : []
}

function previousForDaysList(days: readonly number[], todayISO: string): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  const dates: string[] = []
  for (let delta = -60; delta <= 1; delta++) {
    const shifted = shiftMonth(year, month, delta)
    for (const day of safeDays) {
      const dateISO = clampDayOfMonth(shifted.year, shifted.month, day)
      if (dateISO < todayISO) dates.push(dateISO)
    }
  }
  return Array.from(new Set(dates)).sort().reverse().slice(0, MAX_UPCOMING_PAYDAYS)
}

function upcomingForDays(days: readonly number[], todayISO: string): string[] {
  const safeDays = uniqueDays(days.length > 0 ? days : [30])
  const { year, month } = parseISODate(todayISO)
  const dates: string[] = []
  for (let delta = 0; delta <= 60; delta++) {
    const shifted = shiftMonth(year, month, delta)
    for (const day of safeDays) {
      const dateISO = clampDayOfMonth(shifted.year, shifted.month, day)
      if (dateISO >= todayISO) dates.push(dateISO)
    }
  }
  const unique = Array.from(new Set(dates)).sort()
  return unique.slice(0, MAX_UPCOMING_PAYDAYS)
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
export function detectSalaryRule(state: FinancialState): MovementRule | undefined {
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
      upcoming.push(cursor)
      cursor = addDaysISO(cursor, step)
    }
    const previous: string[] = []
    let previousCursor = addDaysISO(next, -step)
    for (let i = 0; i < MAX_UPCOMING_PAYDAYS; i++) {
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
    upcomingPaydaysISO: upcomingForDays(days, todayISO).filter(
      (dateISO) =>
        dateISO >= rule.startDateISO &&
        (rule.endDateISO === undefined || dateISO <= rule.endDateISO),
    ),
    previousPaydaysISO: previousForDaysList(days, todayISO).filter(
      (dateISO) => dateISO >= rule.startDateISO,
    ),
    ruleId: rule.id,
  }
}

/**
 * Resolves the next and previous payday without storing a second financial
 * model: a salary rule wins, then the days chosen in onboarding, then the 30th.
 */
export function resolvePayCycle(
  state: FinancialState,
  manualDays: readonly number[] | undefined,
  todayISO: string,
): ResolvedPayCycle {
  const rule = detectSalaryRule(state)
  if (rule !== undefined) {
    const detected = resolveFromRule(rule, todayISO)
    if (detected !== undefined) return detected
  }

  const days = uniqueDays(manualDays)
  if (days.length > 0) {
    const next = datesForDays(days, todayISO, 1)[0] ?? todayISO
    const previous = datesForDays(days, todayISO, -1)[0] ?? addDaysISO(next, -30)
    return {
      source: 'manual',
      days,
      nextPaydayISO: next,
      previousPaydayISO: previous,
      daysUntilNextPayday: Math.max(0, daysBetweenISO(todayISO, next)),
      upcomingPaydaysISO: upcomingForDays(days, todayISO),
      previousPaydaysISO: previousForDaysList(days, todayISO),
    }
  }

  const fallbackDays = [30]
  const next = datesForDays(fallbackDays, todayISO, 1)[0] ?? todayISO
  const previous = datesForDays(fallbackDays, todayISO, -1)[0] ?? addDaysISO(next, -30)
  return {
    source: 'estimated',
    days: fallbackDays,
    nextPaydayISO: next,
    previousPaydayISO: previous,
    daysUntilNextPayday: Math.max(0, daysBetweenISO(todayISO, next)),
    upcomingPaydaysISO: upcomingForDays(fallbackDays, todayISO),
    previousPaydaysISO: previousForDaysList(fallbackDays, todayISO),
  }
}

/** Number of paydays in (afterISO, untilISO]. Used by goals and leftovers. */
export function countPaydaysBetween(
  cycle: ResolvedPayCycle,
  afterISO: string,
  untilISO: string,
): number {
  if (untilISO <= afterISO) return 0
  return cycle.upcomingPaydaysISO.filter((dateISO) => dateISO > afterISO && dateISO <= untilISO)
    .length
}
