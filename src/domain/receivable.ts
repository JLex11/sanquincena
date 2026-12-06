import {
  appendLedgerEntry,
  findOpenReceivableCollection,
  findOpenReceivableDisbursement,
} from './ledger'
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

export function upsertReceivableInState(
  state: FinancialState,
  id: string,
  input: Pick<Receivable, 'debtor' | 'title' | 'amount' | 'expectedDateISO' | 'collected'>,
  options?: { deductFromOperating?: boolean; todayISO?: string },
): { state: FinancialState; receivable: Receivable } {
  const existing = state.receivables.find((receivable) => receivable.id === id)
  let saved = saveReceivableDetails(id, input, existing)
  const shouldDeduct =
    !existing && !saved.collected && options?.deductFromOperating === true && saved.amount > 0
  const todayISO = options?.todayISO ?? state.anchorDateISO

  if (shouldDeduct) {
    saved = {
      ...saved,
      disbursementDebit: saved.amount,
      disbursedAtISO: todayISO,
    }
  }

  const existsIdx = state.receivables.findIndex((receivable) => receivable.id === id)
  const receivables =
    existsIdx >= 0
      ? state.receivables.map((receivable, idx) => (idx === existsIdx ? saved : receivable))
      : [...state.receivables, saved]

  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: shouldDeduct
      ? {
          ...state.pockets,
          operatingBalance: state.pockets.operatingBalance - saved.amount,
        }
      : state.pockets,
    receivables,
  }

  if (!shouldDeduct) {
    return { state: next, receivable: saved }
  }

  return {
    receivable: saved,
    state: appendLedgerEntry(next, {
      kind: 'receivable_disbursement',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: -saved.amount,
      operatingDelta: -saved.amount,
      cashAffected: true,
      title: saved.title,
      category: 'Por cobrar',
      sourceId: saved.id,
    }),
  }
}

export function deleteReceivableFromState(
  state: FinancialState,
  receivableId: string,
  options?: { reverseDisbursement?: boolean; todayISO?: string },
): FinancialState {
  const target = state.receivables.find((receivable) => receivable.id === receivableId)
  if (!target) return state

  const debit =
    options?.reverseDisbursement && !target.collected ? (target.disbursementDebit ?? 0) : 0
  const receivables = state.receivables.filter((receivable) => receivable.id !== receivableId)

  const next: FinancialState = {
    ...state,
    pockets:
      debit > 0
        ? { ...state.pockets, operatingBalance: state.pockets.operatingBalance + debit }
        : state.pockets,
    receivables,
  }

  if (debit <= 0) return next

  const todayISO = options?.todayISO ?? state.anchorDateISO
  const disbursement = findOpenReceivableDisbursement(state, receivableId)
  return appendLedgerEntry(next, {
    kind: 'receivable_disbursement_reversal',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: debit,
    operatingDelta: debit,
    cashAffected: true,
    title: target.title,
    category: 'Por cobrar',
    sourceId: target.id,
    ...(disbursement ? { reversesId: disbursement.id } : {}),
  })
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
