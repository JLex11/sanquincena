import type { Commitment } from './commitments'
import { addDaysISO } from './format'
import type { Pocket, PocketDeltas } from './types'

/** One confirmation must explain every changed pocket, including the opposite
 * signs of a transfer. Matching only the grand total can hide a second change. */
export function balanceSuggestions(
  commitments: readonly Commitment[],
  pockets: readonly Pocket[],
  targets: PocketDeltas,
  todayISO: string,
): Commitment[] {
  const differences = new Map<string, number>()
  for (const pocket of pockets) {
    const target = targets[pocket.id]
    if (target === undefined || target === pocket.balance) continue
    if (pocket.archived || !Number.isSafeInteger(target)) return []
    differences.set(pocket.id, target - pocket.balance)
  }
  if (!differences.size || differences.size > 2) return []
  const earliest = addDaysISO(todayISO, -30)
  const latest = addDaysISO(todayISO, 3)
  return commitments.filter((item) => {
    if (item.status !== 'pending' && item.status !== 'overdue') return false
    if (item.scheduledDateISO < earliest || item.scheduledDateISO > latest) return false
    const amount = Math.abs(item.remainingAmount ?? item.amount)
    if (!Number.isSafeInteger(amount) || !amount) return false
    const delta = differences.get(item.pocketId)
    if (item.direction === 'move') {
      return (
        item.source === 'transfer' &&
        !!item.transferId &&
        !!item.toPocketId &&
        differences.size === 2 &&
        delta === -amount &&
        differences.get(item.toPocketId) === amount
      )
    }
    if (differences.size !== 1 || delta !== (item.direction === 'in' ? amount : -amount))
      return false
    return (
      item.source === 'rule' ||
      (item.source === 'receivable' && item.direction === 'in' && !!item.receivableId)
    )
  })
}
