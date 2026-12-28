import { openInstallment } from './amortization'
import { blockPreviousDebtPaymentReversals } from './debtPayment'
import { clampDayOfMonth } from './format'
import type { Debt, FinancialState } from './types'
import { isValidISODate } from './validation'

/** Reconciles a loan statement without recording a payment or moving cash. */
export function syncDebtStatementInState(
  state: FinancialState,
  debtId: string,
  input: { balance: number; nextPaymentDateISO: string; expectedDebt: Debt },
  todayISO: string,
  id: string,
): { ok: true; state: FinancialState } | { ok: false; error: string } {
  const debt = state.debts.find((item) => item.id === debtId)
  if (!debt || debt !== input.expectedDebt) {
    return { ok: false, error: 'Tu crédito cambió. Cierra y revisa los datos antes de confirmar.' }
  }
  if (debt.kind !== 'loan' || !debt.active) {
    return { ok: false, error: 'Solo puedes actualizar préstamos activos.' }
  }
  if (!Number.isSafeInteger(input.balance) || input.balance <= 0) {
    return { ok: false, error: 'El saldo debe ser un valor entero mayor a $0.' }
  }
  if (
    !isValidISODate(todayISO) ||
    !isValidISODate(input.nextPaymentDateISO) ||
    input.nextPaymentDateISO < todayISO
  ) {
    return {
      ok: false,
      error: 'La próxima fecha de pago debe ser válida y no puede estar en el pasado.',
    }
  }
  if (openInstallment(debt)) {
    return { ok: false, error: 'Primero completa o deshaz la cuota parcial pendiente.' }
  }
  if (
    debt.payments?.some(
      (payment) => !payment.reversed && payment.dueDateISO >= input.nextPaymentDateISO,
    )
  ) {
    return { ok: false, error: 'La próxima fecha debe ser posterior a las cuotas ya registradas.' }
  }

  const [year, month, day] = input.nextPaymentDateISO.split('-').map(Number) as [
    number,
    number,
    number,
  ]
  const paymentDay =
    clampDayOfMonth(year, month, debt.paymentDay) === input.nextPaymentDateISO
      ? debt.paymentDay
      : day
  const updated: Debt = {
    ...debt,
    balance: input.balance,
    paymentDay,
    scheduleStartDateISO: input.nextPaymentDateISO,
    ...(debt.payments !== undefined ? { payments: blockPreviousDebtPaymentReversals(debt) } : {}),
    statementSyncs: [
      ...(debt.statementSyncs ?? []),
      {
        id,
        dateISO: todayISO,
        previousBalance: debt.balance,
        balance: input.balance,
        nextPaymentDateISO: input.nextPaymentDateISO,
      },
    ],
  }
  return {
    ok: true,
    state: { ...state, debts: state.debts.map((item) => (item === debt ? updated : item)) },
  }
}
