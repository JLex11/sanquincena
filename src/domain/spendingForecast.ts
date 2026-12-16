import { expenseCategory } from './expenseCategory'
import { addDaysISO, daysBetweenISO } from './format'
import { economicEntriesOverlappingRange, reversedLedgerIds } from './ledger'
import { OPERATING_POCKET_ID } from './pockets'
import { ruleOccurrenceEventFor } from './ruleOccurrence'
import { ruleOccurrenceDatesBetween } from './ruleSchedule'
import type { SpendingForecast, SpendingHabits } from './spendingForecastTypes'
import { spendingHabits } from './spendingHabits'
import type { FinancialState, ProjectionResult, TimelineEvent } from './types'

/** Only the unplanned part of a habit belongs on top of the contractual cash flow. */
function weeklyCoverage(
  state: FinancialState,
  projection: ProjectionResult,
  today: string,
  habits: SpendingHabits,
) {
  const knownSchedules = new Set<string>()
  const reversed = reversedLedgerIds(state)
  for (const entry of economicEntriesOverlappingRange(
    state,
    addDaysISO(today, -7 * habits.weeks),
    addDaysISO(today, -1),
  )) {
    if (
      entry.kind === 'rule_payment' &&
      entry.sourceId &&
      entry.amount < 0 &&
      !reversed.has(entry.id)
    )
      knownSchedules.add(entry.sourceId)
  }
  const rules = new Map(state.rules.map((rule) => [rule.id, rule]))
  const buckets = new Map(
    habits.categories.map(({ category }) => [category, new Map<number, number>()]),
  )
  function cover(event: TimelineEvent) {
    if (
      event.source !== 'rule' ||
      event.kind !== 'expense' ||
      event.skipped ||
      !event.ruleId ||
      event.scheduledDateISO <= today
    )
      return
    const rule = rules.get(event.ruleId)
    // Established fixed payments were never in the sample. A new schedule can replace prior ad hoc spending.
    if (!rule || rule.vehicleId || (rule.frequency !== 'once' && knownSchedules.has(rule.id)))
      return
    const bucket = buckets.get(expenseCategory(event.category))
    if (!bucket) return
    const week = Math.floor((daysBetweenISO(today, event.scheduledDateISO) - 1) / 7)
    const covered = Math.abs(event.expectedAmount ?? event.amount)
    bucket.set(week, (bucket.get(week) ?? 0) + covered)
  }
  for (const event of projection.timelineEvents) cover(event)
  // Complete the final weekly bucket so a date has the same estimate on the
  // 90-day chart and the year-long series used by the assistant.
  const remaining = (7 - ((projection.points.length - 1) % 7)) % 7
  if (remaining) {
    const last = projection.points[projection.points.length - 1]!.dateISO
    const end = addDaysISO(last, remaining)
    const first = addDaysISO(last, 1)
    const keys = new Set<string>()
    for (const rule of rules.values()) {
      if (!rule.active || rule.kind !== 'expense' || !buckets.has(expenseCategory(rule.category)))
        continue
      for (const date of ruleOccurrenceDatesBetween(rule, first, end))
        keys.add(`${rule.id}:${date}`)
    }
    for (const exception of Object.values(state.exceptions)) {
      const date = exception.overrideDateISO
      if (date && date > last && date <= end && rules.get(exception.ruleId)?.active)
        keys.add(exception.key)
    }
    for (const key of keys) {
      const event = ruleOccurrenceEventFor(state, key)
      if (event && event.scheduledDateISO > last && event.scheduledDateISO <= end) cover(event)
    }
  }
  return buckets
}

/** Derived display series only. No synthetic payments, reservations, or changes to the daily allowance. */
export function spendingForecast(
  state: FinancialState,
  projection: ProjectionResult,
  todayISO: string,
): SpendingForecast | undefined {
  const { points } = projection
  if (projection.error || points.length < 2 || points[0]?.dateISO !== todayISO) return
  const habits = spendingHabits(state, todayISO)
  if (!habits) return
  const coverage = weeklyCoverage(state, projection, todayISO, habits)
  const categories = habits.categories.map(({ category }) => ({ category, amount: 0 }))
  const result = [points[0]]
  let lowestPoint = points[0]
  let estimatedSpending = 0
  for (let index = 1; index < points.length; index++) {
    const original = points[index]!
    const week = Math.floor((index - 1) / 7)
    const day = ((index - 1) % 7) + 1
    for (const [i, habit] of habits.categories.entries()) {
      const planned = coverage.get(habit.category)?.get(week) ?? 0
      // Round cumulative amounts, not the daily rate. Seven installments must equal the weekly amount.
      const cumulative = (n: number) => Math.max(0, Math.round(habit.weekly * (n / 7)) - planned)
      const delta = cumulative(day) - cumulative(day - 1)
      categories[i]!.amount += delta
      estimatedSpending += delta
    }
    const total = original.total - estimatedSpending
    const operatingBalance = original.operatingBalance - estimatedSpending
    if (
      !Number.isSafeInteger(estimatedSpending) ||
      !Number.isSafeInteger(total) ||
      !Number.isSafeInteger(operatingBalance)
    )
      return
    const point = {
      ...original,
      total,
      operatingBalance,
      belowFloor: total < state.liquidityFloor,
      pocketBalances: { ...original.pocketBalances, [OPERATING_POCKET_ID]: operatingBalance },
    }
    result.push(point)
    if (total < lowestPoint.total) lowestPoint = point
  }
  if (!estimatedSpending) return
  return {
    weeks: habits.weeks,
    points: result,
    lowestPoint,
    estimatedSpending,
    projectedEndTotal: result[result.length - 1]!.total,
    categories: categories.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount),
  }
}
