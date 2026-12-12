import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { projectCashFlow } from '../../../domain/projection'
import type { Debt, FinancialState, MovementRule, SimulationPatch } from '../../../domain/types'
import { buildScenarioInsight } from '../scenarioAnalysis'

const TODAY = '2026-01-01'

function setOperatingBalance(state: FinancialState, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === 'operating')
  if (!pocket) throw new Error('missing operating pocket')
  pocket.balance = balance
}

function state(): FinancialState {
  const next = createEmptyFinancialState(TODAY)
  setOperatingBalance(next, 1_000_000)
  const remunerated = next.pockets.find((pocket) => pocket.id === 'remunerated')
  if (remunerated) remunerated.balance = 0
  next.liquidityFloor = 500_000
  return next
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
    amount: 600_000,
    frequency: 'monthly',
    startDateISO: TODAY,
    dayOfMonth: 5,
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
    annualRateEA: 0.3,
    cutoffDay: 1,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    scheduleStartDateISO: TODAY,
  }
}

function insightFor(next: FinancialState, simulation: SimulationPatch) {
  const base = projectCashFlow(next, { startDateISO: TODAY, horizonDays: 30 })
  const scenario = projectCashFlow(next, {
    startDateISO: TODAY,
    horizonDays: 30,
    simulation,
  })
  return buildScenarioInsight({
    state: next,
    base,
    scenario,
    patch: simulation,
    todayISO: TODAY,
    horizonDays: 30,
  })
}

describe('buildScenarioInsight', () => {
  test('a purchase that stays above the floor is safe', () => {
    const insight = insightFor(state(), patch({ oneTimeDeltaToday: -100_000 }))
    expect(insight.verdict).toBe('safe')
    expect(insight.headline).toBe('Te mantienes sobre tu piso')
    expect(insight.margin.scenario).toBe(400_000)
    expect(insight.endDelta).toBe(-100_000)
  })

  test('a purchase that lands exactly on the floor is tight, not safe', () => {
    const insight = insightFor(state(), patch({ oneTimeDeltaToday: -500_000 }))
    expect(insight.verdict).toBe('tight')
    expect(insight.headline).toBe('Quedas justo en el piso')
    expect(insight.margin.scenario).toBe(0)
  })

  test('a purchase below the floor is a dip with date and depth', () => {
    const insight = insightFor(state(), patch({ oneTimeDeltaToday: -600_000 }))
    expect(insight.verdict).toBe('dip')
    expect(insight.headline).toContain('Bajas del piso')
    expect(insight.worstBreach.scenario?.deficit).toBe(100_000)
    expect(insight.firstBreach.scenario?.dateISO).toBe(TODAY)
  })

  test('a purchase that leaves a negative balance is a deficit', () => {
    const insight = insightFor(state(), patch({ oneTimeDeltaToday: -1_200_000 }))
    expect(insight.verdict).toBe('negative')
    expect(insight.headline).toBe('Quedas en negativo')
    expect(insight.margin.scenario).toBe(-700_000)
  })

  test('cancelling the expense that caused the breach improves the result', () => {
    const next = state()
    next.rules = [rule()]
    const insight = insightFor(next, patch({ ruleAdjustments: { rent: { active: false } } }))
    expect(insight.verdict).toBe('improves')
    expect(insight.firstBreach.base?.dateISO).toBe('2026-01-05')
    expect(insight.firstBreach.scenario).toBeNull()
  })

  test('reports monthly sustainability against the real surplus', () => {
    const next = state()
    setOperatingBalance(next, 2_000_000)
    next.rules = [
      rule({ id: 'income', title: 'Salario', kind: 'income', amount: 500_000, dayOfMonth: 1 }),
      rule({ id: 'expense', title: 'Servicios', kind: 'expense', amount: 200_000, dayOfMonth: 2 }),
    ]
    const insight = insightFor(
      next,
      patch({ extraMonthlyExpense: 400_000, extraMonthlyStartISO: TODAY }),
    )
    expect(insight.sustainability).toEqual({
      monthlySurplus: 300_000,
      monthlyCost: 400_000,
      over: 100_000,
    })
  })

  test('does not add debt metrics when the scenario does not touch debt', () => {
    const next = state()
    next.debts = [debt()]
    const insight = insightFor(next, patch({ oneTimeDeltaToday: -100_000 }))
    expect(insight.metrics.some((metric) => metric.key === 'debt-interest')).toBe(false)
  })

  test('adds debt metrics when the scenario pays debt', () => {
    const next = state()
    setOperatingBalance(next, 3_000_000)
    next.debts = [debt()]
    const insight = insightFor(
      next,
      patch({ extraDebtMonthlyPayment: 100_000, extraDebtTargetId: 'card' }),
    )
    expect(insight.metrics.some((metric) => metric.key === 'debt-interest')).toBe(true)
    expect(insight.metrics.some((metric) => metric.key === 'debt-payoff')).toBe(true)
  })

  test('shows the targeted debt payoff even when another debt stays beyond the horizon', () => {
    const next = state()
    setOperatingBalance(next, 5_000_000)
    next.debts = [
      debt(),
      {
        id: 'loan',
        name: 'Préstamo',
        kind: 'loan',
        balance: 5_000_000,
        monthlyPayment: 50_000,
        annualRateEA: 0.3,
        cutoffDay: 1,
        paymentDay: 10,
        extraPayments: [],
        active: true,
        scheduleStartDateISO: TODAY,
      },
    ]
    const insight = insightFor(
      next,
      patch({ extraDebtMonthlyPayment: 2_200_000, extraDebtTargetId: 'card' }),
    )
    const payoff = insight.metrics.find((metric) => metric.key === 'debt-payoff')
    expect(payoff).toBeDefined()
    // The card liquidates with the first quota + extra payment; the loan
    // keeps the aggregate "all debts paid" date beyond the horizon, which
    // must not mask the card payoff.
    expect(payoff!.scenario).not.toBe('Más allá del horizonte')
    expect(payoff!.delta).toBe('Dentro')
    expect(payoff!.label).toContain('Tarjeta')
    expect(insight.debts.find((item) => item.debtId === 'card')?.scenarioPayoffDateISO).toBe(
      '2026-01-05',
    )
  })

  test('does not use the focal payoff fallback when the scenario adds a new debt', () => {
    const next = state()
    setOperatingBalance(next, 5_000_000)
    // Small enough that the base quota liquidates the card inside the
    // horizon, so the aggregate base date exists for contrast.
    next.debts = [{ ...debt(), balance: 90_000 }]
    const insight = insightFor(
      next,
      patch({
        extraDebtMonthlyPayment: 2_200_000,
        extraDebtTargetId: 'card',
        newDebt: {
          name: 'Compra financiada',
          principal: 5_000_000,
          annualRateEA: 0.1,
          termMonths: 60,
          startDateISO: TODAY,
        },
      }),
    )
    const payoff = insight.metrics.find((metric) => metric.key === 'debt-payoff')
    expect(payoff).toBeDefined()
    // The card liquidates, but the scenario also adds a debt that stays
    // beyond the horizon: the aggregate must not be masked by the card date.
    expect(payoff!.label).toBe('Deuda libre')
    expect(payoff!.scenario).toBe('Más allá del horizonte')
    expect(payoff!.delta).toBe('—')
  })

  test('lists the simulated purchase and the real rent as causes', () => {
    const next = state()
    setOperatingBalance(next, 1_500_000)
    next.rules = [rule({ amount: 300_000 })]
    const insight = insightFor(
      next,
      patch({ oneTimeDeltaToday: -900_000, oneTimeDeltaDateISO: TODAY }),
    )
    expect(insight.causes.map((cause) => cause.title)).toContain('Gasto simulado')
    expect(insight.causes.map((cause) => cause.title)).toContain('Arriendo')
  })
})
