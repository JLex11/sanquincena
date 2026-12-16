import { ledgerCashDelta, ledgerPocketDelta, reversedLedgerIds } from './ledger'
import { pocketBalance, totalPocketBalance } from './pockets'
import type { FinancialState, TimelineEvent } from './types'

// Replay backwards in registration order, including reversals and corrections.
// An effective date can be backdated and the economic amount may not move cash.
export function recordedBalances(
  state: FinancialState,
  pocketId?: string,
): ReadonlyMap<string, number> {
  const result = new Map<string, number>()
  const entries = state.ledger ?? []
  const reversed = reversedLedgerIds(state)
  let balance = pocketId === undefined ? totalPocketBalance(state) : pocketBalance(state, pocketId)
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (
      entry.kind === 'rule_payment' &&
      entry.occurrenceKey &&
      !entry.estimatedDate &&
      !reversed.has(entry.id) &&
      !result.has(entry.occurrenceKey)
    ) {
      result.set(entry.occurrenceKey, Math.round(balance))
    }
    balance -= pocketId === undefined ? ledgerCashDelta(entry) : ledgerPocketDelta(entry, pocketId)
  }
  return result
}

/** Projected running totals include unpaid income even on a paid event's row. */
export function movementBalance(event: TimelineEvent, recorded?: ReadonlyMap<string, number>) {
  if (event.skipped || event.source === 'card_purchase') return undefined
  if (!event.paid) return event.balanceAfter
  if (event.source !== 'rule' || event.historicalAmountUnknown) return undefined
  return recorded?.get(event.ruleId ? `${event.ruleId}:${event.originalDateISO}` : event.key)
}
