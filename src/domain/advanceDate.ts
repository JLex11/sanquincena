import { daysBetweenISO } from './format'
import { appendLedgerEntry } from './ledger'
import { eaToDailyRate } from './rates'
import type { FinancialState } from './types'

export function futureFinancialDate(state: FinancialState, todayISO: string): string | undefined {
  const dates = [state.anchorDateISO, state.cashAccruedThroughISO].filter(
    (date): date is string => date !== undefined && date > todayISO,
  )
  dates.sort()
  return dates[dates.length - 1]
}

/** Accrue only confirmed pocket funds; scheduled transactions remain unconfirmed. */
export function accruePastPocketYield(state: FinancialState, todayISO: string): FinancialState {
  const from = state.cashAccruedThroughISO ?? state.anchorDateISO
  const days = daysBetweenISO(from, todayISO)
  if (days <= 0) return state
  const balance = state.pockets.remuneratedBalance
  const rate = eaToDailyRate(state.pockets.remuneratedRateEA)
  const accruedBalance = balance > 0 ? balance * (1 + rate) ** days : balance
  if (!Number.isFinite(accruedBalance) || Math.abs(accruedBalance) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError('El rendimiento acumulado supera el límite numérico seguro.')
  }
  const next: FinancialState = {
    ...state,
    cashAccruedThroughISO: todayISO,
    pockets: {
      ...state.pockets,
      remuneratedBalance: accruedBalance,
    },
  }
  const accrued = accruedBalance - balance
  if (accrued === 0) return next

  return appendLedgerEntry(next, {
    kind: 'yield_accrual',
    effectiveDateISO: todayISO,
    recordedDateISO: todayISO,
    amount: accrued,
    remuneratedDelta: accrued,
    cashAffected: true,
    title: 'Rendimiento',
    category: 'Rendimientos',
  })
}
