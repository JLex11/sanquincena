import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { projectCashFlow } from '../projection'
import type { Debt, FinancialState, MovementRule, SimulationPatch } from '../types'

const TODAY = '2026-01-01'

/** Sets the balances of the two default pockets without rebuilding them. */
function setBalances(
  state: FinancialState,
  operatingBalance: number,
  remuneratedBalance = 0,
): void {
  const operating = state.pockets.find((pocket) => pocket.id === 'operating')
  const remunerated = state.pockets.find((pocket) => pocket.id === 'remunerated')
  if (!operating || !remunerated) throw new Error('missing default pockets')
  operating.balance = operatingBalance
  remunerated.balance = remuneratedBalance
}

function emptyState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  setBalances(state, 1_000_000, 0)
  return state
}

function patch(overrides: Partial<SimulationPatch> = {}): SimulationPatch {
  return {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
    ...overrides,
  }
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 100_000,
    frequency: 'monthly',
    startDateISO: TODAY,
    dayOfMonth: 5,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

function debt(overrides: Partial<Debt> = {}): Debt {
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
    ...overrides,
  }
}

describe('projectCashFlow scenario overlays', () => {
  test('applies a one-time delta on its own date and emits a scenario event', () => {
    const state = emptyState()
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 10,
      simulation: patch({ oneTimeDeltaToday: -200_000, oneTimeDeltaDateISO: '2026-01-05' }),
    })

    expect(result.points.slice(0, 4).map((point) => point.total)).toEqual([
      1_000_000, 1_000_000, 1_000_000, 1_000_000,
    ])
    expect(result.points[4]?.total).toBe(800_000)
    const event = result.timelineEvents.find((item) => item.source === 'scenario')
    expect(event).toMatchObject({
      dateISO: '2026-01-05',
      amount: -200_000,
      kind: 'expense',
      balanceAfter: 800_000,
    })
  })

  test('applies recurring changes only inside the requested window', () => {
    const state = emptyState()
    setBalances(state, 0)
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 90,
      simulation: patch({
        extraMonthlyIncome: 100_000,
        extraMonthlyStartISO: '2026-02-01',
        extraMonthlyEndISO: '2026-03-15',
      }),
    })

    const events = result.timelineEvents.filter((item) => item.source === 'scenario')
    expect(events.map((item) => item.dateISO)).toEqual(['2026-02-01', '2026-03-01'])
    expect(events.every((item) => item.amount === 100_000)).toBe(true)
    expect(result.projectedEndTotal).toBe(200_000)
  })

  test('labels a monthly expense cut as an income scenario event', () => {
    const state = emptyState()
    setBalances(state, 0)
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 40,
      simulation: patch({ extraMonthlyExpense: -100_000, extraMonthlyStartISO: TODAY }),
    })

    const event = result.timelineEvents.find((item) => item.source === 'scenario')
    expect(event).toMatchObject({
      title: 'Recorte mensual simulado',
      kind: 'income',
      amount: 100_000,
    })
    expect(result.projectedEndTotal).toBeGreaterThan(0)
  })

  test('cancels a rule without touching its paid history', () => {
    const state = emptyState()
    state.rules = [rule()]
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 60,
      simulation: patch({ ruleAdjustments: { rent: { active: false } } }),
    })

    expect(result.timelineEvents.filter((item) => item.ruleId === 'rent')).toHaveLength(0)
    expect(result.projectedEndTotal).toBe(1_000_000)
  })

  test('reduces a rule amount', () => {
    const state = emptyState()
    state.rules = [rule()]
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 60,
      simulation: patch({ ruleAdjustments: { rent: { amount: 50_000 } } }),
    })

    const rentEvents = result.timelineEvents.filter((item) => item.ruleId === 'rent')
    expect(rentEvents.map((item) => item.amount)).toEqual([-50_000, -50_000])
    expect(result.projectedEndTotal).toBe(900_000)
  })

  test('delays a single income occurrence by N days', () => {
    const state = emptyState()
    setBalances(state, 0)
    state.rules = [
      rule({
        id: 'salary',
        title: 'Salario',
        kind: 'income',
        amount: 200_000,
        dayOfMonth: 15,
      }),
    ]
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 31,
      simulation: patch({
        incomeDelay: { ruleId: 'salary', originalDateISO: '2026-01-15', delayDays: 10 },
      }),
    })

    const salary = result.timelineEvents.find((item) => item.ruleId === 'salary')
    expect(salary).toMatchObject({
      dateISO: '2026-01-25',
      scheduledDateISO: '2026-01-25',
      originalDateISO: '2026-01-15',
      amount: 200_000,
    })
  })

  test('adds a synthetic debt with its own schedule and outcome', () => {
    const state = emptyState()
    setBalances(state, 0)
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({
        newDebt: {
          name: 'Moto',
          principal: 1_200_000,
          annualRateEA: 0,
          termMonths: 12,
          startDateISO: TODAY,
        },
      }),
    })

    const debtEvents = result.timelineEvents.filter((item) => item.debtId === 'scenario-new-debt')
    expect(debtEvents).toHaveLength(12)
    expect(debtEvents[0]).toMatchObject({ title: 'Cuota Moto', amount: -100_000 })
    expect(result.projectedEndTotal).toBe(-1_200_000)
    expect(result.debtOutcomes?.find((item) => item.debtId === 'scenario-new-debt')).toMatchObject({
      payoffDateISO: '2026-12-01',
      totalInterest: 0,
    })
  })

  test('applies a one-time debt payment and lowers future interest', () => {
    const state = emptyState()
    setBalances(state, 2_000_000)
    state.debts = [debt({ annualRateEA: 0.3 })]
    const base = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 365 })
    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtOneTimePayment: 500_000, extraDebtTargetId: 'card' }),
    })

    const oneTime = result.timelineEvents.find((item) => item.title.includes('Abono extra'))
    expect(oneTime).toMatchObject({
      dateISO: TODAY,
      amount: -500_000,
      debtId: 'card',
    })
    const baseOutcome = base.debtOutcomes?.find((item) => item.debtId === 'card')
    const scenarioOutcome = result.debtOutcomes?.find((item) => item.debtId === 'card')
    expect(scenarioOutcome!.totalInterest).toBeLessThan(baseOutcome!.totalInterest)
    expect(scenarioOutcome!.payoffDateISO! < baseOutcome!.payoffDateISO!).toBe(true)
  })

  test('applies a one-time payment to installment plans instead of double-counting principal', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const base = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 365 })
    const baseCuotas = base.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    expect(baseCuotas.map((item) => item.amount)).toEqual([-775_000, -775_000, -775_000, -775_000])

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtOneTimePayment: 2_200_000, extraDebtTargetId: 'card' }),
    })
    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    // The lump sum shrinks the plan principal, so the quotas drop instead of
    // the full original cuotas being charged on top of the payment.
    expect(cuotas.map((item) => item.amount)).toEqual([-225_000, -225_000, -225_000, -225_000])
    const outcome = result.debtOutcomes?.find((item) => item.debtId === 'card')
    expect(outcome).toMatchObject({
      payoffDateISO: '2026-04-15',
      totalInterest: 0,
      // One-time payment + quota principal == the balance, never more.
      totalPrincipal: 3_100_000,
    })
  })

  test('a one-time payment covering the full balance stops every card quota', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtOneTimePayment: 3_100_000, extraDebtTargetId: 'card' }),
    })

    expect(
      result.timelineEvents.filter((item) => item.debtId === 'card' && item.source === 'debt'),
    ).toHaveLength(0)
    expect(result.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: TODAY,
      totalPrincipal: 3_100_000,
    })
  })

  test('a large monthly extra payment liquidates a plan card and stops its quotas', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtMonthlyPayment: 2_200_000, extraDebtTargetId: 'card' }),
    })

    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    // First quota (775K) + extra (2.2M) nearly clears the balance; only a
    // small remainder is charged the following month, then quotas stop.
    expect(cuotas.map((item) => item.dateISO)).toEqual(['2026-01-15', '2026-02-15'])
    expect(cuotas[0]).toMatchObject({ amount: -2_975_000, scenarioExtraAmount: 2_200_000 })
    const outcome = result.debtOutcomes?.find((item) => item.debtId === 'card')
    expect(outcome?.payoffDateISO).toBe('2026-02-15')
    expect(outcome?.totalPrincipal).toBe(3_100_000)
  })

  test('caps the first statement override at the post-payment balance without double-counting', () => {
    const state = emptyState()
    setBalances(state, 6_000_000)
    state.debts = [
      debt({
        balance: 5_200_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        currentStatementOverride: { amount: 3_100_000, dueDateISO: '2026-01-15' },
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtOneTimePayment: 2_200_000, extraDebtTargetId: 'card' }),
    })

    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    // The 2.2M lump sum plus the projected statement quota clears the card
    // in the first cycle; the override payment is capped at what remains.
    expect(cuotas).toHaveLength(1)
    expect(cuotas[0]?.dateISO).toBe('2026-01-15')
    expect(result.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: '2026-01-15',
      totalPrincipal: 5_200_000,
    })
  })

  test('keeps principal accounting exact when plan principal exceeds the recorded balance', () => {
    const state = emptyState()
    setBalances(state, 6_000_000)
    state.debts = [
      debt({
        // Inconsistent legacy data: the active plan owes more than the balance.
        balance: 2_000_000,
        monthlyPayment: 0,
        annualRateEA: 0,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_000_000,
            remainingPrincipal: 3_000_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtOneTimePayment: 1_000_000, extraDebtTargetId: 'card' }),
    })

    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    expect(cuotas.map((item) => item.amount)).toEqual([-500_000, -500_000, -500_000, -500_000])
    expect(result.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: '2026-04-15',
      totalPrincipal: 3_000_000,
    })
  })

  test('does not charge card-rate interest on interest-free plans in the monthly-extra runner', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtMonthlyPayment: 100_000, extraDebtTargetId: 'card' }),
    })

    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    expect(cuotas.length).toBeGreaterThan(0)
    expect(cuotas.every((item) => item.interestAmount === 0)).toBe(true)
    expect(result.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: '2026-04-15',
      totalInterest: 0,
      totalPrincipal: 3_100_000,
    })
  })

  test('prepaid months without a scheduled quota still apply the extra payment', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-04-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtMonthlyPayment: 500_000, extraDebtTargetId: 'card' }),
    })

    const cuotas = result.timelineEvents.filter(
      (item) => item.debtId === 'card' && item.source === 'debt',
    )
    // January–March have no scheduled quota, but the targeted extra prepays
    // principal instead of vanishing until April.
    expect(cuotas.slice(0, 3).map((item) => item.dateISO)).toEqual([
      '2026-01-15',
      '2026-02-15',
      '2026-03-15',
    ])
    expect(cuotas.slice(0, 3).every((item) => item.scenarioExtraAmount === 500_000)).toBe(true)
    expect(cuotas.every((item) => item.interestAmount === 0)).toBe(true)
    expect(result.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: '2026-05-15',
      totalInterest: 0,
      totalPrincipal: 3_100_000,
    })
  })

  test('does not invent card-rate interest for a plan due beyond the schedule cap', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra futura',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2030-01-15',
            principalAmount: 3_100_000,
            remainingPrincipal: 3_100_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtMonthlyPayment: 100_000, extraDebtTargetId: 'card' }),
    })

    const outcome = result.debtOutcomes?.find((item) => item.debtId === 'card')
    expect(outcome?.totalInterest).toBe(0)
    expect(outcome?.totalPrincipal).toBe(1_200_000)
    expect(outcome?.payoffDateISO).toBeNull()
  })

  test('tracks the full schedule obligation in the monthly runner with inconsistent data', () => {
    const state = emptyState()
    setBalances(state, 5_000_000)
    state.debts = [
      debt({
        // Plans owe 3.0M while the recorded balance says 2.0M.
        balance: 2_000_000,
        monthlyPayment: 0,
        annualRateEA: 0,
        paymentDay: 15,
        paymentStrategy: 'minimum_estimated',
        installmentPlans: [
          {
            id: 'plan-1',
            title: 'Compra a cuotas',
            category: 'Compras',
            purchaseDateISO: '2025-12-20',
            firstDueDateISO: '2026-01-15',
            principalAmount: 3_000_000,
            remainingPrincipal: 3_000_000,
            installmentsTotal: 4,
            installmentsPaid: 0,
            interestFree: true,
          },
        ],
      }),
    ]

    const withExtra = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 365,
      simulation: patch({ extraDebtMonthlyPayment: 100_000, extraDebtTargetId: 'card' }),
    })
    expect(withExtra.debtOutcomes?.find((item) => item.debtId === 'card')).toMatchObject({
      payoffDateISO: '2026-04-15',
      totalInterest: 0,
      totalPrincipal: 3_000_000,
    })

    const base = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 365 })
    expect(base.debtOutcomes?.find((item) => item.debtId === 'card')?.totalPrincipal).toBe(
      3_000_000,
    )
  })

  test('restricts the extra monthly pool to the chosen debt', () => {
    const state = emptyState()
    state.debts = [
      debt({
        id: 'high',
        name: 'Alta tasa',
        annualRateEA: 0.4,
        balance: 600_000,
        monthlyPayment: 50_000,
      }),
      debt({
        id: 'low',
        name: 'Baja tasa',
        annualRateEA: 0.1,
        balance: 600_000,
        monthlyPayment: 50_000,
      }),
    ]

    const result = projectCashFlow(state, {
      startDateISO: TODAY,
      horizonDays: 180,
      simulation: patch({ extraDebtMonthlyPayment: 100_000, extraDebtTargetId: 'low' }),
    })

    const lowExtra = result.timelineEvents.filter(
      (item) => item.debtId === 'low' && (item.scenarioExtraAmount ?? 0) > 0,
    )
    const highExtra = result.timelineEvents.filter(
      (item) => item.debtId === 'high' && (item.scenarioExtraAmount ?? 0) > 0,
    )
    expect(lowExtra.length).toBeGreaterThan(0)
    expect(highExtra).toHaveLength(0)
  })
})
