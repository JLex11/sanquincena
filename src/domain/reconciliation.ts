import { daysBetweenISO } from './format'
import { appendLedgerEntry } from './ledger'
import type { FinancialState, ReconcileBalanceInput } from './types'

function normalizeCopInt(value: number): number {
  const rounded = Math.round(value)
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded
}

export function reconcileRealBalanceToday(
  state: FinancialState,
  adjustment: ReconcileBalanceInput,
  todayISO: string,
): FinancialState {
  daysBetweenISO(todayISO, todayISO)
  if (
    state.anchorDateISO > todayISO ||
    (state.cashAccruedThroughISO !== undefined && state.cashAccruedThroughISO > todayISO)
  ) {
    throw new RangeError('La fecha del dispositivo es anterior a la fecha del saldo guardado.')
  }

  if (adjustment.operatingBalance !== undefined && !Number.isFinite(adjustment.operatingBalance)) {
    throw new RangeError('El saldo de cuenta operativa debe ser un número finito.')
  }
  if (
    adjustment.remuneratedBalance !== undefined &&
    !Number.isFinite(adjustment.remuneratedBalance)
  ) {
    throw new RangeError('El saldo del bolsillo remunerado debe ser un número finito.')
  }
  if (
    adjustment.totalOperatingAdjustment !== undefined &&
    !Number.isFinite(adjustment.totalOperatingAdjustment)
  ) {
    throw new RangeError('El saldo total real debe ser un número finito.')
  }

  const remuneratedBalance =
    adjustment.remuneratedBalance !== undefined
      ? normalizeCopInt(adjustment.remuneratedBalance)
      : state.pockets.remuneratedBalance

  let operatingBalance = state.pockets.operatingBalance
  if (adjustment.operatingBalance !== undefined) {
    operatingBalance = normalizeCopInt(adjustment.operatingBalance)
  } else if (adjustment.totalOperatingAdjustment !== undefined) {
    operatingBalance = normalizeCopInt(adjustment.totalOperatingAdjustment) - remuneratedBalance
  }

  const next: FinancialState = {
    ...state,
    initialized: true,
    anchorDateISO: todayISO,
    pendingSinceISO: state.pendingSinceISO ?? state.anchorDateISO,
    cashAccruedThroughISO: todayISO,
    lastReconciledAt: new Date().toISOString(),
    paidOccurrenceAdjustments: Object.fromEntries(
      Object.entries(state.paidOccurrenceAdjustments ?? {}).filter(([, entry]) =>
        entry.pocketId === 'operating'
          ? adjustment.operatingBalance === undefined &&
            adjustment.totalOperatingAdjustment === undefined
          : adjustment.remuneratedBalance === undefined,
      ),
    ),
    receivables: state.receivables.map((receivable) => {
      if (
        adjustment.operatingBalance === undefined &&
        adjustment.totalOperatingAdjustment === undefined
      ) {
        return receivable
      }
      const resetCollection = receivable.collectionCredit !== undefined
      const resetDisbursement = receivable.disbursementDebit !== undefined
      if (!resetCollection && !resetDisbursement) return receivable
      return {
        ...receivable,
        ...(resetCollection ? { collectionCredit: 0 } : {}),
        ...(resetDisbursement ? { disbursementDebit: 0 } : {}),
      }
    }),
    debts: state.debts.map((debt) => ({
      ...debt,
      scheduleStartDateISO: debt.scheduleStartDateISO ?? state.anchorDateISO,
      ...(debt.payments &&
      (adjustment.operatingBalance !== undefined ||
        adjustment.totalOperatingAdjustment !== undefined)
        ? { payments: debt.payments.map((payment) => ({ ...payment, cashDebited: false })) }
        : {}),
    })),
    pockets: {
      ...state.pockets,
      operatingBalance,
      remuneratedBalance,
    },
  }

  const operatingDelta = operatingBalance - state.pockets.operatingBalance
  const remuneratedDelta = remuneratedBalance - state.pockets.remuneratedBalance
  if (operatingDelta === 0 && remuneratedDelta === 0) return next

  return appendLedgerEntry(next, {
    kind: 'balance_adjustment',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: operatingDelta + remuneratedDelta,
    operatingDelta,
    remuneratedDelta,
    cashAffected: true,
    title: 'Ajuste de saldo real',
    category: 'Reconciliación',
  })
}
