import type { FinancialState, LedgerEntry } from './types'

export interface ReceivableEffect {
  kind: 'loan' | 'collection'
  economicAmount: number
}

// Older split receipts only stored the allocations on each account. Reversed
// parts still describe the original receipt, even across reporting periods.
const legacyTotals = new WeakMap<FinancialState['receivables'], Map<string, number>>()
function allocatedPrincipal(state: FinancialState, id: string) {
  let totals = legacyTotals.get(state.receivables)
  if (!totals) {
    totals = new Map()
    for (const account of state.receivables) {
      for (const part of account.collections ?? []) {
        if (part.id.startsWith('split:'))
          totals.set(part.id, (totals.get(part.id) ?? 0) + part.amount)
      }
    }
    legacyTotals.set(state.receivables, totals)
  }
  return totals.get(id)
}

export function receivableEffect(
  state: FinancialState,
  entry: LedgerEntry,
): ReceivableEffect | undefined {
  if (entry.kind === 'receivable_disbursement' || entry.kind === 'receivable_disbursement_reversal')
    return { kind: 'loan', economicAmount: 0 }
  if (entry.kind !== 'receivable_collection' && entry.kind !== 'receivable_collection_reversal')
    return undefined
  const id = entry.sourceRecordId
  const principal = id?.startsWith('split:')
    ? (entry.principal ?? allocatedPrincipal(state, id))
    : undefined
  const amount = Math.abs(entry.amount)
  const extra =
    principal !== undefined &&
    Number.isSafeInteger(principal) &&
    principal > 0 &&
    principal < amount
      ? amount - principal
      : 0
  return {
    kind: 'collection',
    economicAmount: extra && entry.kind === 'receivable_collection_reversal' ? -extra : extra,
  }
}
