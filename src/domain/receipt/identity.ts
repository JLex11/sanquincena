import { daysBetweenISO } from '../format'
import { isEconomicMovement } from '../ledger'
import type { LedgerEntry } from '../types'
import { merchantKey } from './text'
import type { ReceiptIdentity, ReceiptObservation } from './types'

export function identityFor(observation: ReceiptObservation): ReceiptIdentity {
  const date = observation.occurredAtISO
  const amount = observation.amount ?? 0
  const party = merchantKey(observation.merchant)
  const card = observation.cardLast4 ?? ''

  const strongKey =
    observation.nit !== undefined && observation.nit !== ''
      ? `receipt:nit:${observation.nit}:${date}:${amount}`
      : `receipt:${party}:${date}:${amount}:${card}`

  const softKey = party !== '' ? `receipt:${party}:${amount}:${date}` : `receipt:${amount}:${date}`

  return { strongKey, softKey }
}

/**
 * Cross-checks a receipt against real ledger movements. A match only forces
 * review: two coffees with the same amount on the same day are legitimate.
 */
export function findLedgerDuplicate(
  entries: readonly LedgerEntry[],
  observation: ReceiptObservation,
): LedgerEntry | undefined {
  const amount = observation.amount
  if (amount === undefined || amount <= 0) return undefined
  const signed = observation.direction === 'income' ? amount : -amount

  const reversed = new Set<string>()
  for (const entry of entries) {
    if (entry.reversesId !== undefined) reversed.add(entry.reversesId)
  }

  return entries.find((entry) => {
    if (!isEconomicMovement(entry) || entry.reversesId !== undefined) return false
    // A reversal leaves the original append-only entry in the ledger; it must
    // not keep flagging the movement after the undo.
    if (reversed.has(entry.id)) return false
    if (entry.amount !== signed) return false
    return Math.abs(daysBetweenISO(entry.effectiveDateISO, observation.occurredAtISO)) <= 1
  })
}

/** A matching adjustment is a reason to check cash impact, never proof of a purchase. */
export function findReceiptAdjustment(
  entries: readonly LedgerEntry[],
  observation: Pick<ReceiptObservation, 'amount' | 'direction' | 'occurredAtISO'>,
  pocketId: string,
): LedgerEntry | undefined {
  if (!observation.amount || observation.amount <= 0) return undefined
  const signed = observation.direction === 'income' ? observation.amount : -observation.amount
  return entries.find(
    (entry) =>
      entry.kind === 'balance_adjustment' &&
      entry.cashAffected &&
      entry.effectiveDateISO === observation.occurredAtISO &&
      entry.pocketDeltas[pocketId] === signed &&
      !entries.some((other) => other.reversesId === entry.id),
  )
}
