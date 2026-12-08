import { appendLedgerEntry } from './ledger'
import { applyPocketDeltas, getPocket, pocketBalance, pocketName } from './pockets'
import type { FinancialState, PocketDeltas, PocketId, PocketTransfer } from './types'

export interface PocketTransferInput {
  from: PocketId
  to: PocketId
  amount: number
  dateISO?: string
  note?: string
}

export type PocketTransferResult =
  | { ok: true; state: FinancialState; transfer: PocketTransfer }
  | { ok: false; error: string }

function transferTitle(state: FinancialState, transfer: PocketTransfer): string {
  if (transfer.note && transfer.note.trim().length > 0) return transfer.note.trim()
  const destination = pocketName(state, transfer.to)
  return transfer.to === 'operating' ? `Retiro a ${destination}` : `Transferencia a ${destination}`
}

function transferDeltas(transfer: PocketTransfer): PocketDeltas {
  return {
    [transfer.from]: -transfer.amount,
    [transfer.to]: transfer.amount,
  }
}

function applyTransfer(
  state: FinancialState,
  transfer: PocketTransfer,
  recordedDateISO: string,
): FinancialState {
  const deltas = transferDeltas(transfer)
  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: applyPocketDeltas(state.pockets, deltas),
    transfers: state.transfers.map((item) =>
      item.id === transfer.id ? { ...item, completedAtISO: recordedDateISO } : item,
    ),
  }

  return appendLedgerEntry(next, {
    kind: 'pocket_transfer',
    effectiveDateISO: transfer.dateISO,
    recordedDateISO,
    amount: 0,
    pocketDeltas: deltas,
    cashAffected: true,
    title: transferTitle(state, transfer),
    category: 'Transferencia',
    sourceId: transfer.id,
  })
}

function createTransfer(
  state: FinancialState,
  input: PocketTransferInput,
  id: string,
  todayISO: string,
  roundAmount: boolean,
): PocketTransferResult {
  if (input.from === input.to) {
    return { ok: false, error: 'El bolsillo de origen y destino deben ser distintos.' }
  }
  const fromPocket = getPocket(state, input.from)
  if (!fromPocket || fromPocket.archived === true) {
    return { ok: false, error: 'El bolsillo de origen no existe o está archivado.' }
  }
  const toPocket = getPocket(state, input.to)
  if (!toPocket || toPocket.archived === true) {
    return { ok: false, error: 'El bolsillo de destino no existe o está archivado.' }
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: 'El monto de la transferencia debe ser mayor a $0.' }
  }

  const amount = roundAmount ? Math.round(input.amount) : input.amount
  const dateISO = input.dateISO ?? todayISO
  const transfer: PocketTransfer = {
    id,
    from: input.from,
    to: input.to,
    amount,
    dateISO,
  }
  if (input.note !== undefined && input.note.trim() !== '') {
    transfer.note = input.note.trim()
  }

  if (dateISO > todayISO) {
    return {
      ok: true,
      state: {
        ...state,
        initialized: true,
        transfers: [...state.transfers, transfer],
      },
      transfer,
    }
  }

  const sourceBalance = pocketBalance(state, input.from)
  if (sourceBalance < amount) {
    return { ok: false, error: 'Saldo insuficiente en el bolsillo de origen.' }
  }

  const completed: PocketTransfer = { ...transfer, completedAtISO: todayISO }
  const applied = applyTransfer(
    { ...state, transfers: [...state.transfers, completed] },
    completed,
    todayISO,
  )
  return { ok: true, state: applied, transfer: completed }
}

/** User-entered COP transfers are rounded to whole pesos. */
export function createPocketTransfer(
  state: FinancialState,
  input: PocketTransferInput,
  id: string,
  todayISO: string,
): PocketTransferResult {
  return createTransfer(state, input, id, todayISO, true)
}

/**
 * Moves the exact pocket balance (including fractional yield) into another
 * pocket. Used when archiving a pocket so it always ends at zero.
 */
export function movePocketBalanceExact(
  state: FinancialState,
  input: PocketTransferInput,
  id: string,
  todayISO: string,
): PocketTransferResult {
  return createTransfer(state, input, id, todayISO, false)
}

export function confirmPocketTransfer(
  state: FinancialState,
  transferId: string,
  todayISO: string,
): PocketTransferResult {
  const transfer = state.transfers.find((item) => item.id === transferId && !item.completedAtISO)
  if (!transfer) {
    return { ok: false, error: 'No hay una transferencia pendiente con ese identificador.' }
  }
  const fromPocket = getPocket(state, transfer.from)
  const toPocket = getPocket(state, transfer.to)
  if (!fromPocket || fromPocket.archived === true || !toPocket || toPocket.archived === true) {
    return { ok: false, error: 'Alguno de los bolsillos de la transferencia está archivado.' }
  }
  const sourceBalance = pocketBalance(state, transfer.from)
  if (sourceBalance < transfer.amount) {
    return { ok: false, error: 'Saldo insuficiente en el bolsillo de origen.' }
  }
  return { ok: true, state: applyTransfer(state, transfer, todayISO), transfer }
}
