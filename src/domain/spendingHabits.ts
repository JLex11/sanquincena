import { expenseCategory } from './expenseCategory'
import { economicEntriesOverlappingRange, reversedLedgerIds } from './ledger'
import { addDaysISO, daysBetweenISO, medianNumber } from './recurrence/cadence'
import type { SpendingHabits } from './spendingForecastTypes'
import type { FinancialState } from './types'

const VARIABLE_CATEGORIES = new Set(['Alimentación', 'Transporte', 'Ocio', 'Mascotas'])
const MAX_WEEKS = 8
const MIN_ACTIVE_WEEKS = 4

/** Rolling seven-day blocks end yesterday. Today is still in progress. */
export function spendingHabits(
  state: FinancialState,
  todayISO: string,
): SpendingHabits | undefined {
  const start = addDaysISO(todayISO, -7 * MAX_WEEKS)
  const end = addDaysISO(todayISO, -1)
  if (!start || !end || !state.ledger?.length) return

  const rules = new Map(state.rules.map((rule) => [rule.id, rule]))
  const reversed = reversedLedgerIds(state)
  const byCategory = new Map<string, number[]>()
  let weeks = 0

  for (const entry of economicEntriesOverlappingRange(state, start, end)) {
    // Credit purchases already affect cash via the card schedule.
    if (
      entry.kind !== 'rule_payment' ||
      !entry.cashAffected ||
      entry.amount >= 0 ||
      !Number.isSafeInteger(entry.amount) ||
      entry.estimatedDate ||
      entry.vehicleId ||
      entry.reversesId ||
      reversed.has(entry.id)
    )
      continue

    const category = expenseCategory(entry.category)
    if (!VARIABLE_CATEGORIES.has(category)) continue
    const ruleId = entry.sourceId ?? entry.occurrenceKey?.slice(0, -11)
    const rule = ruleId ? rules.get(ruleId) : undefined
    // Archived facts can outlive their rule, losing the original cadence.
    if (rule?.kind !== 'expense' || rule.frequency !== 'once' || rule.vehicleId) continue
    const days = daysBetweenISO(entry.effectiveDateISO, end)
    if (days === null) continue
    const index = Math.floor(days / 7)
    const totals = byCategory.get(category) ?? Array<number>(MAX_WEEKS).fill(0)
    totals[index] = totals[index]! - entry.amount
    byCategory.set(category, totals)
    weeks = Math.max(weeks, index + 1)
  }

  const categories: SpendingHabits['categories'] = []
  for (const [category, totals] of byCategory) {
    if (!totals[0] && !totals[1]) continue
    const active = totals.filter((value) => value > 0)
    if (active.length < MIN_ACTIVE_WEEKS || !active.every(Number.isSafeInteger)) continue
    // The median limits exceptional purchases. Preserve gaps between active weeks
    // without assuming zero spending before the first observed week.
    const weekly = Math.round(medianNumber(active) * (active.length / weeks))
    if (weekly > 0 && Number.isSafeInteger(weekly)) categories.push({ category, weekly })
  }
  if (!categories.length) return
  categories.sort((a, b) => b.weekly - a.weekly || a.category.localeCompare(b.category))
  return { weeks, categories }
}
