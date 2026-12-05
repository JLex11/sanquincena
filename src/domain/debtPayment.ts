import { generateDebtSchedule } from './amortization'
import { addDaysISO } from './format'
import { appendLedgerEntry, findOpenDebtPayment } from './ledger'
import type { Debt, FinancialState } from './types'

type Result = { ok: true; state: FinancialState } | { ok: false; error: string }

export function blockPreviousDebtPaymentReversals(debt: Debt): Debt['payments'] {
  return debt.payments?.map((payment) =>
    payment.reversed ? payment : { ...payment, reversalBlocked: true },
  )
}

export function recordDebtInstallment(
  state: FinancialState,
  debtId: string,
  todayISO: string,
  id: string,
  expectedDueDateISO?: string,
  deductFromOperating = true,
): Result {
  const debt = state.debts.find((item) => item.id === debtId)
  if (!debt) return { ok: false, error: 'La deuda no tiene una cuota pendiente.' }
  if (!debt.active || debt.balance <= 0)
    return { ok: false, error: 'La deuda no tiene una cuota pendiente.' }
  const row = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? state.anchorDateISO, 1)
    .rows[0]
  if (!row || row.payment <= 0) return { ok: false, error: 'La cuota debe ser mayor a cero.' }
  if (expectedDueDateISO && row.dateISO !== expectedDueDateISO)
    return { ok: false, error: 'Primero debes registrar la cuota anterior pendiente.' }
  const record = {
    id,
    paidDateISO: todayISO,
    dueDateISO: row.dateISO,
    payment: row.payment,
    interest: row.interest,
    principal: row.principal,
    startingBalance: row.startingBalance,
    endingBalance: row.endingBalance,
    cashDebited: deductFromOperating,
  }
  const next: FinancialState = {
    ...state,
    pockets: {
      ...state.pockets,
      operatingBalance: state.pockets.operatingBalance - (deductFromOperating ? row.payment : 0),
    },
    debts: state.debts.map((item) =>
      item.id === debtId
        ? {
            ...item,
            balance: row.endingBalance,
            scheduleStartDateISO: addDaysISO(row.dateISO, 1),
            payments: [...(item.payments ?? []), record],
          }
        : item,
    ),
  }
  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'debt_payment',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: -row.payment,
      operatingDelta: deductFromOperating ? -row.payment : 0,
      cashAffected: deductFromOperating,
      title: `Cuota ${debt.name}`,
      category: 'Deudas',
      sourceId: debtId,
      sourceRecordId: id,
      interest: row.interest,
      principal: row.principal,
    }),
  }
}

export function reverseDebtInstallment(
  state: FinancialState,
  debtId: string,
  todayISO?: string,
): Result {
  const debt = state.debts.find((item) => item.id === debtId)
  const payment = debt?.payments
    ?.slice()
    .reverse()
    .find((item) => !item.reversed)
  if (!debt || !payment) return { ok: false, error: 'No hay un pago de cuota para revertir.' }
  if (payment.reversalBlocked)
    return { ok: false, error: 'La deuda cambió después del pago. Ajusta la deuda manualmente.' }
  if (debt.balance !== payment.endingBalance)
    return { ok: false, error: 'El saldo cambió después del pago. Ajusta la deuda manualmente.' }

  const reversalDate = todayISO ?? payment.paidDateISO
  const next: FinancialState = {
    ...state,
    pockets: {
      ...state.pockets,
      operatingBalance:
        state.pockets.operatingBalance + (payment.cashDebited ? payment.payment : 0),
    },
    debts: state.debts.map((item) =>
      item.id === debtId
        ? {
            ...item,
            balance: payment.startingBalance,
            scheduleStartDateISO: payment.dueDateISO,
            payments: item.payments?.map((entry) =>
              entry.id === payment.id ? { ...entry, reversed: true } : entry,
            ),
          }
        : item,
    ),
  }
  const original = findOpenDebtPayment(state, debtId, payment.id)
  return {
    ok: true,
    state: appendLedgerEntry(next, {
      kind: 'debt_payment_reversal',
      effectiveDateISO: reversalDate,
      recordedDateISO: reversalDate,
      amount: payment.payment,
      operatingDelta: payment.cashDebited ? payment.payment : 0,
      cashAffected: payment.cashDebited,
      title: `Reverso cuota ${debt.name}`,
      category: 'Deudas',
      sourceId: debtId,
      sourceRecordId: payment.id,
      ...(original ? { reversesId: original.id } : {}),
    }),
  }
}
