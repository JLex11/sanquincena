import { exactCombination } from '../collectionSplit'
import { normalizeDebtorKey } from '../receivable'
import { isValidISODate } from '../recurrence/cadence'
import type { FinancialState, LedgerEntry } from '../types'

/** Candidates for explicit confirmation. One ledger receipt can cover several accounts. */
export function collectionLinks(
  state: FinancialState,
  amount: number,
  dateISO: string,
  excludedIds: readonly string[] = [],
): { debtor: string; entryIds: string[] }[] {
  if (!Number.isSafeInteger(amount) || amount <= 0 || !isValidISODate(dateISO)) return []
  const ledger = state.ledger ?? []
  const excluded = new Set(excludedIds)
  for (const entry of ledger) {
    if (entry.kind === 'receivable_collection_reversal' && entry.reversesId)
      excluded.add(entry.reversesId)
  }
  const names = new Map(state.receivables.map((row) => [row.id, row.debtor.trim()]))
  const groups = new Map<string, { debtor: string; entries: LedgerEntry[] }>()
  for (const entry of ledger) {
    if (
      entry.kind !== 'receivable_collection' ||
      !entry.cashAffected ||
      !entry.sourceId ||
      entry.effectiveDateISO !== dateISO ||
      excluded.has(entry.id) ||
      !Number.isSafeInteger(entry.amount) ||
      entry.amount <= 0 ||
      entry.amount > amount
    )
      continue
    const debtor = names.get(entry.sourceId)
    if (!debtor) continue
    const key = normalizeDebtorKey(debtor)
    const group = groups.get(key)
    if (group) group.entries.push(entry)
    else groups.set(key, { debtor, entries: [entry] })
  }
  const links = []
  for (const { debtor, entries } of groups.values()) {
    const match = exactCombination(entries, amount)
    if (match) links.push({ debtor, entryIds: match.map((entry) => entry.id) })
  }
  return links
}
