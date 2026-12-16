import { OPERATING_POCKET_ID } from './pockets'
import type { Pocket, PocketDeltas } from './types'

// Supplying an unchanged pocket to reconciliation would also seal its past payments.
export function balanceTargets(pockets: readonly Pocket[], edits: PocketDeltas, total?: number) {
  const targets: PocketDeltas = {}
  let current = 0
  let delta = 0
  for (const pocket of pockets) {
    if (pocket.archived) continue
    current += pocket.balance
    const value = edits[pocket.id]
    if (total === undefined && value !== undefined && value !== pocket.balance) {
      targets[pocket.id] = value
      delta += value - pocket.balance
    }
  }
  if (total !== undefined && total !== current) {
    const operating = pockets.find((p) => p.id === OPERATING_POCKET_ID && !p.archived)
    if (operating) {
      delta = total - current
      targets[operating.id] = operating.balance + delta
    }
  }
  return { targets, current, delta, nextTotal: current + delta }
}
