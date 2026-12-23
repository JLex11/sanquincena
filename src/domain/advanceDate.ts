import { daysBetweenISO } from './format'
import { appendLedgerEntry } from './ledger'
import { applyPocketDeltas } from './pockets'
import { eaToDailyRate } from './rates'
import type { FinancialState, PocketDeltas } from './types'

export function futureFinancialDate(state: FinancialState, todayISO: string): string | undefined {
  const dates = [state.anchorDateISO, state.cashAccruedThroughISO].filter(
    (date): date is string => date !== undefined && date > todayISO,
  )
  dates.sort()
  return dates[dates.length - 1]
}

/**
 * Validates that accruing pocket yield through `todayISO` stays within the safe
 * integer range without allocating updated pockets or ledger entries.
 */
export function assertSafePocketYield(state: FinancialState, todayISO: string): void {
  const from = state.cashAccruedThroughISO ?? state.anchorDateISO
  const days = daysBetweenISO(from, todayISO)
  if (days <= 0) return

  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    if (pocket.rateEA <= 0 || pocket.balance <= 0) continue
    const dailyRate = eaToDailyRate(pocket.rateEA)
    const accruedBalance = pocket.balance * (1 + dailyRate) ** days
    if (!Number.isFinite(accruedBalance) || Math.abs(accruedBalance) > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('El rendimiento acumulado supera el límite numérico seguro.')
    }
  }
}

/** Accrue only confirmed pocket funds; scheduled transactions remain unconfirmed. */
export function accruePastPocketYield(state: FinancialState, todayISO: string): FinancialState {
  const from = state.cashAccruedThroughISO ?? state.anchorDateISO
  const days = daysBetweenISO(from, todayISO)
  if (days <= 0) return state

  const deltas: PocketDeltas = {}
  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    if (pocket.rateEA <= 0 || pocket.balance <= 0) continue
    const dailyRate = eaToDailyRate(pocket.rateEA)
    const accruedBalance = pocket.balance * (1 + dailyRate) ** days
    if (!Number.isFinite(accruedBalance) || Math.abs(accruedBalance) > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('El rendimiento acumulado supera el límite numérico seguro.')
    }
    const accrued = accruedBalance - pocket.balance
    if (accrued !== 0) deltas[pocket.id] = accrued
  }

  const next: FinancialState = {
    ...state,
    cashAccruedThroughISO: todayISO,
    pockets: applyPocketDeltas(state.pockets, deltas),
  }

  let accruedState = next
  for (const [pocketId, accrued] of Object.entries(deltas)) {
    accruedState = appendLedgerEntry(accruedState, {
      kind: 'yield_accrual',
      effectiveDateISO: todayISO,
      recordedDateISO: todayISO,
      amount: accrued,
      pocketDeltas: { [pocketId]: accrued },
      cashAffected: true,
      title: 'Rendimiento',
      category: 'Rendimientos',
    })
  }
  return accruedState
}
