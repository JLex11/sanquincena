import { daysBetweenISO } from '../format'
import { ledgerPrimaryPocketId } from '../ledger'
import { merchantKey } from '../receipt/text'
import type { FinancialState, LedgerEntry } from '../types'
import { isValidISODate } from './dates'
import { matchPocketForObservation } from './pocketMatch'
import type { TransactionObservation } from './types'

/** Advisory match, never a reason to mutate or silently merge either movement. */
export function findInboxLedgerDuplicate(
  state: FinancialState,
  observation: TransactionObservation | undefined,
): LedgerEntry | undefined {
  if (
    observation?.currency !== 'COP' ||
    observation.type !== 'purchase' ||
    observation.direction !== 'expense' ||
    observation.cardKind === 'credit' ||
    !Number.isFinite(observation.amount) ||
    observation.amount <= 0 ||
    !isValidISODate(observation.occurredAtISO)
  )
    return undefined

  const party = merchantKey(observation.merchant)
  // Generic and missing labels are not evidence of the same purchase.
  if (party.length < 2 || party === 'compra' || party === 'gasto') return undefined
  const account = matchPocketForObservation(state.pockets, observation)
  const entries = state.ledger ?? []
  const reversed = new Set(
    entries
      .filter((e) => e.kind === 'rule_payment_reversal' && e.reversesId)
      .map((e) => e.reversesId),
  )
  return entries.find((entry) => {
    if (
      entry.kind !== 'rule_payment' ||
      reversed.has(entry.id) ||
      entry.estimatedDate ||
      entry.amount !== -observation.amount ||
      !isValidISODate(entry.effectiveDateISO) ||
      Math.abs(daysBetweenISO(entry.effectiveDateISO, observation.occurredAtISO)) > 1 ||
      merchantKey(entry.title) !== party
    )
      return false
    const entryPocket =
      ledgerPrimaryPocketId(entry) ??
      state.rules.find((rule) => rule.id === entry.sourceId)?.pocketId
    return !account || !entryPocket || account.id === entryPocket
  })
}
