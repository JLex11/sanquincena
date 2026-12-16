import { transferPartyKey } from '../domain/debtParties'
import { transferAccountKey } from '../domain/inbox/transferAccount'
import type { TransactionObservation } from '../domain/inbox/types'
import { pocketAccountLast4 } from '../domain/pockets'
import type { FinancialState } from '../domain/types'
import type { SyncKeyValueStore } from '../storage/kv'
import { collectionIdsForReceipt } from './availableCollectionLinks'
import type { InboxReceipt } from './inboxActions'
import { rememberTransfer, transferParty } from './transferMemory'

export function externalAccount(state: FinancialState, obs?: TransactionObservation) {
  const account = transferAccountKey(obs)
  if (!account || !obs) return
  if (state.pockets.some((p) => !p.archived && pocketAccountLast4(p) === account.slice(-4))) return
  return account
}

export function rememberConfirmedTransfer(
  state: FinancialState,
  obs: TransactionObservation,
  receipt: InboxReceipt | undefined,
  sourceId: string,
  store?: SyncKeyValueStore,
) {
  const account = externalAccount(state, obs)
  if (!account || !receipt) return
  if (obs.direction === 'expense') {
    if (
      receipt.kind !== 'bank_match' ||
      (receipt.bank.kind !== 'debt' && receipt.bank.kind !== 'existing')
    )
      return
    if (
      receipt.bank.kind === 'existing' &&
      !state.ledger?.some((e) => e.id === receipt.bank.entryId && e.kind === 'debt_payment')
    )
      return
  } else if (receipt.kind !== 'receivable_collection' && receipt.kind !== 'collection_link') return
  const links = collectionIdsForReceipt(receipt)
  if (links?.length) rememberTransfer({ account, sourceId, links }, store)
}

export function rememberedParty(
  state: FinancialState,
  obs?: TransactionObservation,
  store?: SyncKeyValueStore,
) {
  const account = externalAccount(state, obs)
  if (!account || !obs || obs.merchant || obs.payer) return
  // A current contact or conflicting contact numbers take precedence over history.
  if (transferPartyKey(state, undefined, obs.counterpartyAccount) !== '') return
  return transferParty(state, account, store)
}

/** Enrich matching only. Inbox identity, drafts and the bank's original text stay unchanged. */
export function forTransferMatching(
  state: FinancialState,
  obs: TransactionObservation,
  store?: SyncKeyValueStore,
): TransactionObservation {
  const party = rememberedParty(state, obs, store)
  if (!party) return obs
  return obs.direction === 'income' ? { ...obs, payer: party } : { ...obs, merchant: party }
}
