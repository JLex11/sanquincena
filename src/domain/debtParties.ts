import { normalizeDebtorKey, normalizeDebtorName } from './receivable'
import type { FinancialState } from './types'

export function partyNames(state: Pick<FinancialState, 'debts' | 'receivables'>): string[] {
  const names = new Map<string, string>()
  for (const name of [
    ...state.receivables.map((r) => r.debtor),
    ...state.debts.map((d) => d.creditor),
  ]) {
    if (!name) continue
    const key = normalizeDebtorKey(name)
    if (key && !names.has(key)) names.set(key, normalizeDebtorName(name))
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b))
}

/** A payment title, card suffix or bank issuer is not a person's identity. */
export function transferPartyKey(
  state: Pick<FinancialState, 'receivables'>,
  merchant?: string,
  destination?: string,
) {
  const name = normalizeDebtorKey(merchant ?? '')
  const phone = destination?.replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '')
  if (!phone || !/^3\d{9}$/.test(phone)) return name
  const matches = new Set(
    state.receivables
      .filter((row) => row.contactPhone?.replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '') === phone)
      .map((row) => normalizeDebtorKey(row.debtor)),
  )
  if (!matches.size) return name
  if (matches.size !== 1 || (name && !matches.has(name))) return null
  return [...matches][0]!
}
