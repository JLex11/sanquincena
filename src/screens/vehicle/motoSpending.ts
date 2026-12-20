import { sharePercent } from '../../components/shareMath'
import { addDaysISO } from '../../domain/format'
import type { LedgerEntry, MovementRule, VehicleExpenseKind } from '../../domain/types'
import { VEHICLE_CATEGORY, VEHICLE_EXPENSE_KIND_LABELS } from '../../domain/vehiclePresets'

interface SpendingRow {
  label: string
  net: number
  kind?: VehicleExpenseKind
  singleCategory?: string
  entries: LedgerEntry[]
  share?: string
}

export function motoSpending(
  ledger: readonly LedgerEntry[],
  vehicleId: string,
  todayISO: string,
  period: 'month' | 'year',
) {
  // Match the inclusive windows and signed entries used by buildVehicleSummary.
  const start = period === 'month' ? `${todayISO.slice(0, 7)}-01` : addDaysISO(todayISO, -365)
  const buckets = new Map<string, SpendingRow>()
  for (const entry of ledger) {
    if (
      entry.vehicleId !== vehicleId ||
      entry.effectiveDateISO < start ||
      entry.effectiveDateISO > todayISO ||
      !entry.amount
    )
      continue
    const kind = entry.vehicleExpenseKind
    const label = kind ? VEHICLE_EXPENSE_KIND_LABELS[kind] : entry.category || VEHICLE_CATEGORY
    let row = buckets.get(label)
    if (!row) {
      row = { label, net: 0, kind, singleCategory: entry.category || undefined, entries: [] }
      buckets.set(label, row)
    }
    row.net -= entry.amount
    row.entries.push(entry)
    row.kind ??= kind
    if (row.singleCategory !== entry.category) row.singleCategory = undefined
  }
  const rows = [...buckets.values()].filter((row) => row.net !== 0).sort((a, b) => b.net - a.net)
  let positiveTotal = 0
  let credits = 0
  for (const row of rows) {
    if (row.net > 0) positiveTotal += row.net
    else credits -= row.net
    row.entries.sort(
      (a, b) =>
        b.effectiveDateISO.localeCompare(a.effectiveDateISO) ||
        b.recordedDateISO.localeCompare(a.recordedDateISO),
    )
  }
  // A refund from a different period can leave a category with a credit balance.
  for (const row of rows) {
    if (row.net > 0) row.share = sharePercent(row.net, positiveTotal, row.net < positiveTotal)
  }
  return { rows, positiveTotal, credits }
}

export function motoBudgetComparison(
  rows: ReturnType<typeof motoSpending>['rows'],
  budgetItems: readonly { ruleId: string; amount: number }[],
  rules: readonly Pick<MovementRule, 'id' | 'vehicleExpenseKind'>[],
) {
  const kinds = new Map(rules.map((rule) => [rule.id, rule.vehicleExpenseKind]))
  const labels = new Map<string, string>()
  const budgets = new Map<string, number>()
  // Include unpaid rules in the monthly baseline, but only within the same expense kind.
  for (const { ruleId, amount } of budgetItems) {
    const kind = kinds.get(ruleId)
    if (!kind) continue
    const label = VEHICLE_EXPENSE_KIND_LABELS[kind]
    labels.set(ruleId, label)
    budgets.set(label, (budgets.get(label) ?? 0) + amount)
  }
  const result = new Map<string, { spent: number; budget: number }>()
  for (const { label, entries, net } of rows) {
    const budget = budgets.get(label)
    if (!budget || net <= 0) continue
    let spent = 0
    for (const entry of entries) {
      if (!entry.sourceId || labels.get(entry.sourceId) !== label) continue
      if (entry.kind === 'rule_payment' && entry.amount < 0) spent -= entry.amount
      if (entry.kind === 'rule_payment_reversal' && entry.amount > 0) spent -= entry.amount
    }
    if (spent > 0) result.set(label, { spent, budget })
  }
  return result
}
