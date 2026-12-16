import type { BankMatch } from '../../domain/inbox/bankResolution'
import { normalizeDebtorKey } from '../../domain/receivable'

export type DebtChoice = Extract<BankMatch, { kind: 'debt' }>

export function payableGroups(debts: DebtChoice[], amount: number) {
  const groups = new Map<
    string,
    { label: string; value: string; rows: DebtChoice[]; maximum: number }
  >()
  for (const debt of debts) {
    const value = debt.creditor
      ? `party:${normalizeDebtorKey(debt.creditor)}`
      : `debt:${debt.debtId}`
    const group = groups.get(value) ?? {
      label: debt.creditor ?? debt.title,
      value,
      rows: [],
      maximum: 0,
    }
    group.rows.push(debt)
    group.maximum += debt.maximum
    groups.set(value, group)
  }
  return [...groups.values()].filter((group) => group.maximum >= amount)
}

export function initialDebtSplit(debts: readonly DebtChoice[], total: number) {
  const sameParty = new Set(debts.map((d) => normalizeDebtorKey(d.creditor ?? ''))).size === 1
  const exact = sameParty && debts.reduce((sum, debt) => sum + debt.dueAmount, 0) === total
  return new Map(debts.map((debt) => [debt.id, exact ? debt.dueAmount : 0]))
}

export function reviewDebtSplit(
  debts: readonly DebtChoice[],
  total: number,
  amounts: ReadonlyMap<string, number>,
) {
  const parts = []
  let left = total
  let invalid = false
  let first: DebtChoice | undefined
  for (const debt of debts) {
    const amount = amounts.get(debt.id) ?? 0
    if (!amount) continue
    first ??= debt
    parts.push({ id: debt.id, amount })
    left -= amount
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > debt.maximum) invalid = true
  }
  return { left, invalid, first, parts, complete: left === 0 && !invalid && parts.length > 1 }
}
