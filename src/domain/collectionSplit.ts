import { normalizeDebtorKey, receivableRemainingAmount } from './receivable'
import type { Receivable } from './types'

export { isCompleteSplit } from './receivable'

export interface CollectionAllocation {
  receivableId: string
  amount: number
}

export interface CollectionSplit {
  allocations: CollectionAllocation[]
  /** Explicit choice for money left after the debt has been paid. */
  extraIncome?: number
}

export interface CollectionSplitInput extends CollectionSplit {
  amount: number
  dateISO: string
  pocketId?: string
  affectsCash: boolean
}

export type CollectionSplitResult =
  | {
      ok: true
      receivableId: string
      collectionId: string
      pocketId: string
      settled: boolean
      remainingAfter: number
    }
  | { ok: false; error: string }

/** null means uniqueness could not be established. undefined means no exact subset. */
export function exactCombination<T extends { amount: number }>(
  rows: readonly T[],
  amount: number,
): T[] | null | undefined {
  const found = exactCombinations(rows, amount, 2)
  return !found || found.length > 1 ? null : found[0]
}

/** Positive amounts only. A single row can contribute at most once to each choice. */
export function exactCombinations<T extends { amount: number }>(
  rows: readonly T[],
  amount: number,
  limit: number,
): T[][] | null {
  const sums = new Map<number, T[][]>([[0, [[]]]])
  let checksLeft = 32_768
  for (const row of rows) {
    if (row.amount <= 0 || row.amount > amount) continue
    // Bound work even when many debts have the same amount and few distinct sums.
    checksLeft -= sums.size
    if (checksLeft < 0) return null
    for (const [sum, choices] of [...sums]) {
      const next = sum + row.amount
      if (next > amount) continue
      const prior = sums.get(next) ?? []
      if (prior.length >= limit) continue
      const added = choices.slice(0, limit - prior.length).map((parts) => [...parts, row])
      sums.set(next, prior.concat(added))
      if (next === amount && prior.length + added.length === limit) return sums.get(next)!
      // Avoid unbounded subset search on a large imported portfolio.
      if (sums.size > 4096) return null
    }
  }
  return sums.get(amount) ?? []
}

export function suggestSplit(
  receivables: readonly Receivable[],
  amount: number,
): CollectionSplit | undefined {
  if (!Number.isSafeInteger(amount) || amount <= 0) return
  const pending = receivables.filter((row) => receivableRemainingAmount(row) > 0)
  if (!pending.length || new Set(pending.map((row) => normalizeDebtorKey(row.debtor))).size !== 1)
    return
  const rows = pending
    .sort((a, b) => a.expectedDateISO.localeCompare(b.expectedDateISO))
    .map((row) => ({ receivableId: row.id, amount: receivableRemainingAmount(row) }))
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  if (amount >= total) return { allocations: rows }
  const individual = rows.filter((row) => row.amount === amount)
  if (individual.length > 0)
    return individual.length === 1 ? { allocations: individual } : undefined
  const combination = exactCombination(rows, amount)
  if (combination === null) return
  if (combination) return { allocations: combination }
  const allocations: CollectionAllocation[] = []
  let left = amount
  for (const row of rows) {
    const applied = Math.min(left, row.amount)
    allocations.push({ ...row, amount: applied })
    left -= applied
    if (!left) break
  }
  return { allocations }
}
