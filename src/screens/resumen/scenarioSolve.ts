import { clampDayOfMonth, daysBetweenISO } from '../../domain/format'
import { totalPocketBalance } from '../../domain/pockets'
import { projectCashFlow } from '../../domain/projection'
import type { FinancialState, ProjectionResult, SimulationPatch } from '../../domain/types'

export interface SolveResult {
  amount: number
  feasible: boolean
  reason?: string
}

export interface SolveInput {
  state: FinancialState
  todayISO: string
  horizonDays: number
  /** Other scenario fields that must stay in place while solving. */
  patch?: SimulationPatch
}

function floorOf(state: FinancialState): number {
  return Number.isFinite(state.liquidityFloor) && state.liquidityFloor > 0
    ? state.liquidityFloor
    : 0
}

function run(
  state: FinancialState,
  todayISO: string,
  horizonDays: number,
  patch: SimulationPatch,
): ProjectionResult {
  return projectCashFlow(state, {
    startDateISO: todayISO,
    horizonDays,
    simulation: { ...patch, enabled: true },
    includePoints: false,
    includeTimelineEvents: false,
  })
}

function staysAboveFloor(result: ProjectionResult, floor: number): boolean {
  return result.error === undefined && (result.lowestPoint?.total ?? 0) >= floor
}

/** Adds whole months, clamping the day to the target month length. */
export function addMonthsISO(dateISO: string, months: number): string {
  const parts = dateISO.split('-').map(Number) as [number, number, number]
  const zeroBased = parts[0] * 12 + (parts[1] - 1) + Math.trunc(months)
  const year = Math.floor(zeroBased / 12)
  const month = (((zeroBased % 12) + 12) % 12) + 1
  return clampDayOfMonth(year, month, parts[2])
}

function basePatchFor(input: SolveInput, dateISO: string): SimulationPatch {
  return {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
    ...input.patch,
    oneTimeDeltaDateISO: input.patch?.oneTimeDeltaDateISO ?? dateISO,
  }
}

/**
 * Largest purchase on a date that still keeps the whole path above the floor.
 * Today's liquid cash above the floor is only the starting upper bound: a
 * purchase dated after future income can safely exceed it, so the bound
 * doubles while it stays feasible (the floor check rejects overspend).
 */
export function maxSafeOneTimeSpend(input: SolveInput & { dateISO?: string }): SolveResult {
  const floor = floorOf(input.state)
  const totalToday = Math.round(totalPocketBalance(input.state))
  const upper = Math.max(0, totalToday - floor)
  const dateISO = input.dateISO ?? input.todayISO
  if (dateISO < input.todayISO || daysBetweenISO(input.todayISO, dateISO) >= input.horizonDays) {
    return { amount: 0, feasible: false, reason: 'La compra está fuera del periodo proyectado.' }
  }
  const basePatch = basePatchFor(input, dateISO)
  const withSpend = (amount: number) =>
    run(input.state, input.todayISO, input.horizonDays, {
      ...basePatch,
      oneTimeDeltaToday: -amount,
      oneTimeDeltaDateISO: dateISO,
    })

  if (!staysAboveFloor(withSpend(0), floor)) {
    return {
      amount: 0,
      feasible: false,
      reason: 'Ya estás por debajo del piso; primero hay que cerrar ese hueco.',
    }
  }

  const cap = 100_000_000
  let bound = Math.min(Math.max(upper, 100_000), cap)
  let boundFeasible = staysAboveFloor(withSpend(bound), floor)
  while (bound < cap && boundFeasible) {
    bound = Math.min(bound * 2, cap)
    boundFeasible = staysAboveFloor(withSpend(bound), floor)
  }
  if (boundFeasible) return { amount: bound, feasible: true }

  let low = 0
  let high = bound
  for (let i = 0; i < 32; i++) {
    if (high - low <= 1) break
    // Ceiling keeps the search moving when only the upper bound is feasible.
    const mid = Math.ceil((low + high) / 2)
    if (staysAboveFloor(withSpend(mid), floor)) low = mid
    else high = mid - 1
  }
  return { amount: low, feasible: true }
}

type MonthlySolveField = 'income' | 'expense'

/**
 * Largest recurring expense increase that still keeps the whole path above the
 * floor. It is the mirror question of minMonthlyExtra: "how much more can I
 * spend each month?" instead of "how much do I need?".
 */
export function maxMonthlyExpenseIncrease(input: SolveInput & { startISO?: string }): SolveResult {
  const floor = floorOf(input.state)
  const startISO = input.startISO ?? input.todayISO
  const basePatch = basePatchFor(input, startISO)
  const withAmount = (amount: number) =>
    run(input.state, input.todayISO, input.horizonDays, {
      ...basePatch,
      extraMonthlyStartISO: startISO,
      extraMonthlyIncome: 0,
      extraMonthlyExpense: amount,
    })

  if (!staysAboveFloor(withAmount(0), floor)) {
    return {
      amount: 0,
      feasible: false,
      reason: 'Ya estás por debajo del piso; primero hay que cerrar ese hueco.',
    }
  }

  const cap = 100_000_000
  let upper = 100_000
  while (upper < cap && staysAboveFloor(withAmount(upper), floor)) upper *= 2
  if (staysAboveFloor(withAmount(Math.min(upper, cap)), floor)) {
    return { amount: cap, feasible: true }
  }

  let low = 0
  let high = Math.min(upper, cap)
  for (let i = 0; i < 32; i++) {
    if (high - low <= 1) break
    const mid = Math.ceil((low + high) / 2)
    if (staysAboveFloor(withAmount(mid), floor)) low = mid
    else high = mid - 1
  }
  return { amount: low, feasible: true }
}

/**
 * Smallest recurring monthly change that keeps the path above the floor.
 * A monthly change can only fix days on or after its first overlay date.
 */
export function minMonthlyExtra(
  input: SolveInput & { startISO?: string; field?: MonthlySolveField },
): SolveResult {
  const floor = floorOf(input.state)
  const startISO = input.startISO ?? input.todayISO
  const field = input.field ?? 'income'
  const basePatch = basePatchFor(input, startISO)
  const withAmount = (amount: number) =>
    run(input.state, input.todayISO, input.horizonDays, {
      ...basePatch,
      extraMonthlyStartISO: startISO,
      ...(field === 'income'
        ? { extraMonthlyIncome: amount, extraMonthlyExpense: 0 }
        : { extraMonthlyIncome: 0, extraMonthlyExpense: -amount }),
    })

  if (staysAboveFloor(withAmount(0), floor)) return { amount: 0, feasible: true }

  const cap = 100_000_000
  let upper = 100_000
  while (upper < cap && !staysAboveFloor(withAmount(upper), floor)) upper *= 2
  if (!staysAboveFloor(withAmount(Math.min(upper, cap)), floor)) {
    return {
      amount: 0,
      feasible: false,
      reason:
        'Ni un cambio mensual alcanza: el hueco ocurre antes del primer ajuste o el gasto supera cualquier alivio.',
    }
  }

  let low = 0
  let high = Math.min(upper, cap)
  for (let i = 0; i < 32; i++) {
    if (high - low <= 1) break
    const mid = Math.floor((low + high) / 2)
    if (staysAboveFloor(withAmount(mid), floor)) high = mid
    else low = mid
  }
  return { amount: high, feasible: true }
}

/**
 * Extra monthly debt payment needed to pay every selected debt inside the
 * target window. Uses the same avalanche pool as the scenario projection.
 */
export function minExtraDebtPayment(
  input: SolveInput & { targetMonths: number; targetId?: string },
): SolveResult {
  const debts = input.state.debts.filter(
    (debt) =>
      debt.active &&
      Number.isFinite(debt.balance) &&
      debt.balance > 0 &&
      (input.targetId === undefined || debt.id === input.targetId),
  )
  if (debts.length === 0) return { amount: 0, feasible: true }

  const targetDateISO = addMonthsISO(input.todayISO, Math.max(1, input.targetMonths))
  const totalBalance = debts.reduce((total, debt) => total + debt.balance, 0)
  // The target window can exceed the projection horizon (e.g. liquidate in
  // 24 months over a 90-day projection): payoff dates are only recorded
  // inside the projected window, so the solve must look far enough ahead.
  const solveHorizonDays = Math.max(
    input.horizonDays,
    daysBetweenISO(input.todayISO, targetDateISO) + 31,
  )
  const basePatch = basePatchFor(input, input.todayISO)
  const withAmount = (amount: number) =>
    run(input.state, input.todayISO, solveHorizonDays, {
      ...basePatch,
      extraDebtMonthlyPayment: amount,
      ...(input.targetId !== undefined ? { extraDebtTargetId: input.targetId } : {}),
    })
  const paidByTarget = (result: ProjectionResult): boolean => {
    if (result.error !== undefined) return false
    const outcomes = new Map((result.debtOutcomes ?? []).map((item) => [item.debtId, item]))
    return debts.every((debt) => {
      const outcome = outcomes.get(debt.id)
      return (
        outcome !== undefined &&
        outcome.payoffDateISO !== null &&
        outcome.payoffDateISO <= targetDateISO
      )
    })
  }

  if (paidByTarget(withAmount(0))) return { amount: 0, feasible: true }
  if (!paidByTarget(withAmount(totalBalance))) {
    return {
      amount: 0,
      feasible: false,
      reason: 'Ni abonando el saldo completo se liquida dentro del plazo elegido.',
    }
  }

  let low = 0
  let high = Math.round(totalBalance)
  for (let i = 0; i < 32; i++) {
    if (high - low <= 1) break
    const mid = Math.floor((low + high) / 2)
    if (paidByTarget(withAmount(mid))) high = mid
    else low = mid
  }
  return { amount: high, feasible: true }
}
