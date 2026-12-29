import { daysBetweenISO } from '../format'
import type { InboxItem } from '../inbox/inboxItem'
import type { LedgerEntry } from '../types'
import { findLedgerDuplicate, findReceiptAdjustment, identityFor } from './identity'
import { merchantKey } from './text'
import type { ReceiptAnalysis, ReceiptDuplicate, ReceiptObservation } from './types'

export interface ReceiptCandidate {
  id: string
  contentHash: string
  status: string
  analysis?: ReceiptAnalysis
}

function matchesInboxObservation(item: InboxItem, observation: ReceiptObservation): boolean {
  if (item.result.status === 'rejected') return false
  const other = item.result.observation
  if (!other || other.direction !== observation.direction) return false
  if (observation.amount === undefined || other.amount !== observation.amount) return false
  if (Math.abs(daysBetweenISO(other.occurredAtISO, observation.occurredAtISO)) > 1) return false
  const otherParty = merchantKey(other.merchant ?? other.payer ?? other.location)
  const ownParty = merchantKey(observation.merchant)
  if (otherParty === '' || ownParty === '') return true
  return otherParty === ownParty || otherParty.includes(ownParty) || ownParty.includes(otherParty)
}

export interface ReceiptReview {
  duplicate?: ReceiptDuplicate
  duplicateKey?: string
  adjustmentId?: string
}

/** Used for the displayed values and again with the latest data at commit time. */
export function reviewReceipt(
  item: ReceiptCandidate,
  analysis: ReceiptAnalysis | undefined,
  receipts: readonly ReceiptCandidate[],
  inbox: readonly InboxItem[],
  ledger: readonly LedgerEntry[],
  pocketId: string | undefined,
): ReceiptReview {
  if (analysis?.status === 'rejected' || !analysis?.observation) return {}
  const observation = analysis.observation
  const identity = analysis.identity ?? identityFor(observation)
  const matches: ReceiptDuplicate[] = []
  for (const other of receipts) {
    if (other.id === item.id || other.status === 'ignored') continue
    const previous = other.analysis
    if (
      (item.contentHash && item.contentHash === other.contentHash) ||
      (previous &&
        previous.status !== 'rejected' &&
        (!previous.observation || previous.observation.direction === observation.direction) &&
        (previous.identity?.strongKey === identity.strongKey ||
          previous.identity?.softKey === identity.softKey))
    )
      matches.push({ kind: 'receipt', id: other.id })
  }
  for (const other of inbox) {
    if (other.status === 'ignored') continue
    if (
      other.strongKey === identity.strongKey ||
      other.softKey === identity.softKey ||
      matchesInboxObservation(other, observation)
    )
      matches.push({ kind: 'inbox', id: other.id })
  }
  const movement = findLedgerDuplicate(ledger, observation)
  if (movement) matches.push({ kind: 'ledger', id: movement.id })
  const adjustmentId = pocketId
    ? findReceiptAdjustment(ledger, observation, pocketId)?.id
    : undefined
  if (!matches.length) return { adjustmentId }
  // A second identical payment can be appended while the original match is
  // still present. Invalidate consent even when findLedgerDuplicate returns it.
  const duplicateKey = JSON.stringify([
    item.id,
    observation.direction,
    observation.amount,
    observation.occurredAtISO,
    observation.merchant,
    pocketId,
    matches,
    ledger.at(-1)?.id,
  ])
  return { duplicate: matches[0], duplicateKey, adjustmentId }
}

export function receiptReviewError(
  review: ReceiptReview,
  options?: { confirmedDuplicateKey?: string; displayedAdjustmentId?: string },
): string | undefined {
  if (review.duplicateKey !== options?.confirmedDuplicateKey) {
    return review.duplicate
      ? 'Encontramos una posible coincidencia. Confirma si es otro movimiento.'
      : 'La coincidencia cambió. Revisa el movimiento antes de registrarlo.'
  }
  if (review.adjustmentId !== options?.displayedAdjustmentId) {
    return 'El ajuste de saldo cambió. Revisa si el movimiento debe afectar el saldo.'
  }
  return undefined
}
