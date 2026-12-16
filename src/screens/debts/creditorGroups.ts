import { normalizeDebtorKey } from '../../domain/receivable'
import type { Debt, DebtScheduleRow } from '../../domain/types'

interface CreditorGroup {
  key: string
  creditor?: string
  total: number
  rows: { debt: Debt; next?: DebtScheduleRow }[]
}

/** Preserve the earliest due date order of the input, including within each group. */
export function groupUpcomingDebts(rows: CreditorGroup['rows']): CreditorGroup[] {
  const groups = new Map<string, CreditorGroup>()
  for (const row of rows) {
    const creditor = row.debt.creditor?.trim() || undefined
    const key = creditor ? `party:${normalizeDebtorKey(creditor)}` : `debt:${row.debt.id}`
    const group: CreditorGroup = groups.get(key) ?? { key, creditor, total: 0, rows: [] }
    group.total += row.debt.balance
    group.rows.push(row)
    groups.set(key, group)
  }
  return [...groups.values()]
}
