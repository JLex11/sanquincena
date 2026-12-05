import { appendLedgerEntry, findOpenReceivableCollection } from './ledger'
import type { FinancialState, Receivable } from './types'

export function saveReceivableDetails(
  id: string,
  input: Pick<Receivable, 'debtor' | 'title' | 'amount' | 'expectedDateISO' | 'collected'>,
  existing?: Receivable,
): Receivable {
  return {
    ...existing,
    id,
    debtor: input.debtor,
    title: input.title,
    amount: Math.max(0, Math.round(input.amount)),
    expectedDateISO: input.expectedDateISO,
    includedInProjection: true,
    collected: input.collected,
  }
}

export function setReceivableCollected(
  state: FinancialState,
  receivableId: string,
  collected: boolean,
  addToOperating: boolean,
  todayISO: string = state.anchorDateISO,
): FinancialState {
  const target = state.receivables.find((receivable) => receivable.id === receivableId)
  if (!target || target.collected === collected) return state
  const delta = collected ? (addToOperating ? target.amount : 0) : -(target.collectionCredit ?? 0)

  const receivables = state.receivables.map((receivable) => {
    if (receivable.id !== receivableId) return receivable
    if (collected) {
      return {
        ...receivable,
        collected,
        collectionCredit: delta,
        collectedAtISO: todayISO,
        collectedDateEstimated: undefined,
      }
    }
    return {
      ...receivable,
      collected,
      collectionCredit: 0,
      collectedAtISO: undefined,
      collectedDateEstimated: undefined,
    }
  })

  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: { ...state.pockets, operatingBalance: state.pockets.operatingBalance + delta },
    receivables,
  }

  if (collected) {
    return appendLedgerEntry(next, {
      kind: 'receivable_collection',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: target.amount,
      operatingDelta: delta,
      cashAffected: addToOperating && delta !== 0,
      title: target.title,
      category: 'Por cobrar',
      sourceId: target.id,
    })
  }

  const collection = findOpenReceivableCollection(state, receivableId)
  if (!collection && delta === 0) return next

  return appendLedgerEntry(next, {
    kind: 'receivable_collection_reversal',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: -target.amount,
    operatingDelta: delta,
    cashAffected: delta !== 0,
    title: target.title,
    category: 'Por cobrar',
    sourceId: target.id,
    ...(collection ? { reversesId: collection.id } : {}),
  })
}
