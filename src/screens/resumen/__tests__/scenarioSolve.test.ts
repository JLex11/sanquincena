import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { projectCashFlow } from '../../../domain/projection'
import type { Debt, FinancialState, MovementRule } from '../../../domain/types'
import {
  addMonthsISO,
  maxMonthlyExpenseIncrease,
  maxSafeOneTimeSpend,
  minExtraDebtPayment,
  minMonthlyExtra,
} from '../scenarioSolve'

const TODAY = '2026-01-01'

function setOperatingBalance(state: FinancialState, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === 'operating')
  if (!pocket) throw new Error('missing operating pocket')
  pocket.balance = balance
}

function state(): FinancialState {
  const next = createEmptyFinancialState(TODAY)
  setOperatingBalance(next, 1_000_000)
  next.liquidityFloor = 500_000
  return next
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 800_000,
    frequency: 'monthly',
    startDateISO: TODAY,
    dayOfMonth: 10,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

function debt(): Debt {
  return {
    id: 'card',
    name: 'Tarjeta',
    kind: 'credit_card',
    balance: 1_000_000,
    monthlyPayment: 100_000,
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    scheduleStartDateISO: TODAY,
  }
}

describe('scenarioSolve', () => {
  test('maxSafeOneTimeSpend counts income arriving before a future purchase', () => {
    const next = state()
    next.rules = [
      rule({
        id: 'salary',
        title: 'Salario',
        kind: 'income',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: TODAY,
        dayOfMonth: 20,
      }),
    ]
    // Today's cash above the floor is 500K, but a 1M salary lands on the
    // 20th, so a purchase on the 25th can safely reach 1.5M.
    const result = maxSafeOneTimeSpend({
      state: next,
      todayISO: TODAY,
      horizonDays: 60,
      dateISO: '2026-01-25',
    })
    expect(result.feasible).toBe(true)
    expect(result.amount).toBe(1_500_000)
    setOperatingBalance(next, next.liquidityFloor)
    expect(
      maxSafeOneTimeSpend({ state: next, todayISO: TODAY, horizonDays: 60, dateISO: '2026-01-25' })
        .amount,
    ).toBe(1_000_000)
    expect(
      maxSafeOneTimeSpend({ state: next, todayISO: TODAY, horizonDays: 10, dateISO: '2026-01-25' })
        .feasible,
    ).toBe(false)
  })
  test('minExtraDebtPayment solves long targets beyond the projection horizon', () => {
    const next = state()
    next.debts = [
      {
        ...debt(),
        id: 'loan',
        name: 'Préstamo',
        kind: 'loan',
        balance: 3_000_000,
        monthlyPayment: 120_000,
        annualRateEA: 0.28,
        paymentDay: 5,
      },
    ]
    const short = minExtraDebtPayment({
      state: next,
      todayISO: TODAY,
      horizonDays: 90,
      targetMonths: 24,
      targetId: 'loan',
    })
    const long = minExtraDebtPayment({
      state: next,
      todayISO: TODAY,
      horizonDays: 365,
      targetMonths: 24,
      targetId: 'loan',
    })
    // The 24-month target lies beyond a 90-day projection; the answer must
    // not depend on the display horizon.
    expect(short).toEqual(long)
    expect(short.feasible).toBe(true)
    expect(short.amount).toBeGreaterThan(0)
    expect(short.amount).toBeLessThan(3_000_000)
  })
  test('addMonthsISO clamps month-end dates', () => {
    expect(addMonthsISO('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsISO('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonthsISO('2026-12-15', 1)).toBe('2027-01-15')
  })

  test('maxSafeOneTimeSpend stops right at the floor', () => {
    const result = maxSafeOneTimeSpend({ state: state(), todayISO: TODAY, horizonDays: 30 })
    expect(result.feasible).toBe(true)
    expect(result.amount).toBe(500_000)

    const projection = projectCashFlow(state(), {
      startDateISO: TODAY,
      horizonDays: 30,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: 0,
        oneTimeDeltaToday: -result.amount,
        oneTimeDeltaDateISO: TODAY,
        extraDebtMonthlyPayment: 0,
      },
    })
    expect(projection.lowestPoint?.total).toBe(500_000)
  })

  test('maxSafeOneTimeSpend is infeasible when the path is already below the floor', () => {
    const next = state()
    setOperatingBalance(next, 400_000)
    const result = maxSafeOneTimeSpend({ state: next, todayISO: TODAY, horizonDays: 30 })
    expect(result.feasible).toBe(false)
    expect(result.amount).toBe(0)
  })

  test('minMonthlyExtra solves the income needed after a future expense', () => {
    const next = state()
    next.rules = [rule()]
    const result = minMonthlyExtra({
      state: next,
      todayISO: TODAY,
      horizonDays: 60,
      startISO: TODAY,
      field: 'income',
    })
    expect(result.feasible).toBe(true)
    expect(result.amount).toBeGreaterThanOrEqual(300_000)

    const projection = projectCashFlow(next, {
      startDateISO: TODAY,
      horizonDays: 60,
      simulation: {
        enabled: true,
        extraMonthlyIncome: result.amount,
        extraMonthlyExpense: 0,
        oneTimeDeltaToday: 0,
        extraDebtMonthlyPayment: 0,
        extraMonthlyStartISO: TODAY,
      },
    })
    expect(projection.lowestPoint!.total).toBeGreaterThanOrEqual(next.liquidityFloor)
  })

  test('minMonthlyExtra also solves an expense cut', () => {
    const next = state()
    next.rules = [rule()]
    const result = minMonthlyExtra({
      state: next,
      todayISO: TODAY,
      horizonDays: 60,
      startISO: TODAY,
      field: 'expense',
    })
    expect(result.feasible).toBe(true)
    const projection = projectCashFlow(next, {
      startDateISO: TODAY,
      horizonDays: 60,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: -result.amount,
        oneTimeDeltaToday: 0,
        extraDebtMonthlyPayment: 0,
        extraMonthlyStartISO: TODAY,
      },
    })
    expect(projection.lowestPoint!.total).toBeGreaterThanOrEqual(next.liquidityFloor)
  })

  test('maxMonthlyExpenseIncrease finds how much more can be spent each month', () => {
    const next = state()
    setOperatingBalance(next, 3_000_000)
    next.rules = [rule()]
    const result = maxMonthlyExpenseIncrease({
      state: next,
      todayISO: TODAY,
      horizonDays: 60,
      startISO: TODAY,
    })
    expect(result.feasible).toBe(true)
    expect(result.amount).toBeGreaterThan(0)

    const projection = projectCashFlow(next, {
      startDateISO: TODAY,
      horizonDays: 60,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: result.amount,
        oneTimeDeltaToday: 0,
        extraDebtMonthlyPayment: 0,
        extraMonthlyStartISO: TODAY,
      },
    })
    expect(projection.lowestPoint!.total).toBeGreaterThanOrEqual(next.liquidityFloor)
  })

  test('minMonthlyExtra reports when the hole happens before the first overlay', () => {
    const next = state()
    setOperatingBalance(next, 600_000)
    next.rules = [rule({ amount: 700_000, dayOfMonth: 1 })]
    const result = minMonthlyExtra({
      state: next,
      todayISO: TODAY,
      horizonDays: 60,
      startISO: '2026-01-02',
      field: 'income',
    })
    expect(result.feasible).toBe(false)
    expect(result.reason).toBeDefined()
  })

  test('minExtraDebtPayment finds the monthly extra that pays the debt on time', () => {
    const next = state()
    setOperatingBalance(next, 2_000_000)
    next.debts = [debt()]
    const result = minExtraDebtPayment({
      state: next,
      todayISO: TODAY,
      horizonDays: 365,
      targetMonths: 6,
    })
    expect(result.feasible).toBe(true)
    expect(result.amount).toBeGreaterThan(0)
    expect(result.amount).toBeLessThan(100_000)

    const projection = projectCashFlow(next, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: 0,
        oneTimeDeltaToday: 0,
        extraDebtMonthlyPayment: result.amount,
        extraDebtTargetId: 'card',
      },
    })
    const outcome = projection.debtOutcomes?.find((item) => item.debtId === 'card')
    expect(outcome?.payoffDateISO).not.toBeNull()
    expect(outcome!.payoffDateISO! <= addMonthsISO(TODAY, 6)).toBe(true)
  })

  test('returns zero when the goal is already met', () => {
    const next = state()
    next.debts = [debt()]
    const result = minExtraDebtPayment({
      state: next,
      todayISO: TODAY,
      horizonDays: 365,
      targetMonths: 24,
    })
    expect(result).toEqual({ amount: 0, feasible: true })
  })
})
