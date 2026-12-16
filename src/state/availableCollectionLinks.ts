import { currentDebtEntries } from '../domain/debtGroup'
import { bankLinkKey } from '../domain/inbox/bankResolution'
import { collectionLinks } from '../domain/inbox/collectionLinks'
import type { IdentityKeys, TransactionObservation } from '../domain/inbox/types'
import { reversedLedgerIds } from '../domain/ledger'
import type { FinancialState } from '../domain/types'
import type { InboxReceipt } from './inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRegistryDeps,
  registeredCollectionIds,
} from './movementRegistry'

export function previouslyLinkedPaymentCount(
  state: FinancialState,
  identity: IdentityKeys,
  amount: number,
  deps?: MovementRegistryDeps,
) {
  const record = findRegisteredDuplicate({ ...identity, amount: -amount }, deps)
  if (!record?.collectionIds?.length || record.amount !== -amount) return 0
  const keys = new Set(record.collectionIds)
  const current = currentDebtEntries(
    state,
    record.collectionIds.map((key) => key.replace(/^bank:expense:/, '')),
  )
  if (current) return current.length
  const reversed = reversedLedgerIds(state)
  for (const entry of state.ledger ?? []) {
    if (entry.kind === 'debt_payment' && !reversed.has(entry.id))
      keys.delete(bankLinkKey(entry.id, 'expense'))
  }
  return keys.size ? 0 : record.collectionIds.length
}

export function collectionIdsForReceipt(receipt?: InboxReceipt) {
  if (receipt?.kind === 'bank_match') {
    const bank = receipt.bank
    return (bank.entryIds ?? [bank.entryId]).map((id) => bankLinkKey(id, bank.direction))
  }
  if (receipt?.kind === 'collection_link') return receipt.entryIds
  if (receipt?.kind === 'receivable_collection') return [`record:${receipt.collectionId}`]
  return undefined
}

export function availableCollectionLinks(
  state: FinancialState,
  amount: number,
  date: string,
  observation?: TransactionObservation,
) {
  const ids = new Set(registeredCollectionIds())
  for (const entry of state.ledger ?? []) {
    if (entry.sourceRecordId && ids.has(`record:${entry.sourceRecordId}`)) ids.add(entry.id)
  }
  return collectionLinks(state, amount, date, [...ids], observation)
}
