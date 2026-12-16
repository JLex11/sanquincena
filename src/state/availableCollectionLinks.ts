import { bankLinkKey } from '../domain/inbox/bankResolution'
import { collectionLinks } from '../domain/inbox/collectionLinks'
import type { FinancialState } from '../domain/types'
import type { InboxReceipt } from './inboxActions'
import { registeredCollectionIds } from './movementRegistry'

export function collectionIdsForReceipt(receipt?: InboxReceipt) {
  if (receipt?.kind === 'bank_match')
    return [bankLinkKey(receipt.bank.entryId, receipt.bank.direction)]
  if (receipt?.kind === 'collection_link') return receipt.entryIds
  if (receipt?.kind === 'receivable_collection') return [`record:${receipt.collectionId}`]
  return undefined
}

export function availableCollectionLinks(state: FinancialState, amount: number, date: string) {
  const ids = new Set(registeredCollectionIds())
  for (const entry of state.ledger ?? []) {
    if (entry.sourceRecordId && ids.has(`record:${entry.sourceRecordId}`)) ids.add(entry.id)
  }
  return collectionLinks(state, amount, date, [...ids])
}
