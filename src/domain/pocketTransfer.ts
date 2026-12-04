import { appendLedgerEntry } from './ledger'
import type { FinancialState, PocketId, PocketTransfer } from './types'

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

function transferTitle(transfer: PocketTransfer): string {
  if (transfer.note && transfer.note.trim().length > 0) return transfer.note.trim()
  return transfer.to === 'remunerated'
    ? 'Transferencia a bolsillo remunerado'
    : 'Retiro a cuenta operativa'
}

function applyTransfer(
  state: FinancialState,
  transfer: PocketTransfer,
  recordedDateISO: string,
): FinancialState {
  const operatingDelta = transfer.from === 'operating' ? -transfer.amount : transfer.amount
  const remuneratedDelta = transfer.from === 'remunerated' ? -transfer.amount : transfer.amount
  const next: FinancialState = {
    ...state,
    initialized: true,
    pockets: {
      ...state.pockets,
      operatingBalance: state.pockets.operatingBalance + operatingDelta,
      remuneratedBalance: state.pockets.remuneratedBalance + remuneratedDelta,
    },
    transfers: state.transfers.map((item) =>
      item.id === transfer.id ? { ...item, completedAtISO: recordedDateISO } : item,
    ),
  }

  return appendLedgerEntry(next, {
    kind: 'pocket_transfer',
    effectiveDateISO: transfer.dateISO,
    recordedDateISO,
    amount: 0,
    operatingDelta,
    remuneratedDelta,
    cashAffected: true,
    title: transferTitle(transfer),
    category: 'Transferencia',
    sourceId: transfer.id,
  })
}

export function createPocketTransfer(
  state: FinancialState,
  input: PocketTransferInput,
  id: string,
  todayISO: string,
): PocketTransferResult {
  if (input.from === input.to) {
    return { ok: false, error: 'El bolsillo de origen y destino deben ser distintos.' }
  }
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: 'El monto de la transferencia debe ser mayor a $0.' }
  }

  const amount = Math.round(input.amount)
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

  const sourceBalance =
    input.from === 'operating' ? state.pockets.operatingBalance : state.pockets.remuneratedBalance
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

export function confirmPocketTransfer(
  state: FinancialState,
  transferId: string,
  todayISO: string,
): PocketTransferResult {
  const transfer = state.transfers.find((item) => item.id === transferId && !item.completedAtISO)
  if (!transfer) {
    return { ok: false, error: 'No hay una transferencia pendiente con ese identificador.' }
  }
  const sourceBalance =
    transfer.from === 'operating'
      ? state.pockets.operatingBalance
      : state.pockets.remuneratedBalance
  if (sourceBalance < transfer.amount) {
    return { ok: false, error: 'Saldo insuficiente en el bolsillo de origen.' }
  }
  return { ok: true, state: applyTransfer(state, transfer, todayISO), transfer }
}
