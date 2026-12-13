import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { projectCashFlow } from '../../../domain/projection'
import type { Debt, FinancialState, MovementRule, SimulationPatch } from '../../../domain/types'
import { buildScenarioInsight } from '../scenarioAnalysis'
import { debtProjection, presentScenario } from '../scenarioPresentation'
import type { ScenarioIntent } from '../scenarios'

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

function resultFor(intent: ScenarioIntent, next: FinancialState, simulation: SimulationPatch) {
  const opts = { startDateISO: TODAY, horizonDays: 30 }
  const base = projectCashFlow(next, opts)
  const scenario = projectCashFlow(next, { ...opts, simulation })
  const props = {
    intent,
    state: next,
    base,
    scenario,
    todayISO: TODAY,
    patch: simulation,
    insight: insightFor(next, simulation),
  }
  return intent === 'debt'
    ? presentScenario(props, debtProjection(next, TODAY), debtProjection(next, TODAY, simulation))
    : presentScenario(props)
}

describe('scenario presentation', () => {
  test('purchase shows margin, and the gap instead of a negative margin', () => {
    const safe = resultFor('purchase', state(), patch({ oneTimeDeltaToday: -200_000 }))
    expect(safe.hero.value).toBe('$300.000')
    expect(safe.hero.detail).toContain('el 1 de enero')
    expect(safe.overlay.markers).toHaveLength(1)
    expect(safe.overlay.markers[0]?.label).toContain('Compra · mín.')
    const risk = resultFor('purchase', state(), patch({ oneTimeDeltaToday: -700_000 }))
    expect(risk.hero.label).toBe('Te faltarían')
    expect(risk.hero.value).toBe('$200.000')
    const late = resultFor(
      'purchase',
      state(),
      patch({ oneTimeDeltaToday: -1, oneTimeDeltaDateISO: '2026-02-01' }),
    )
    expect(late.hero.detail).toContain('Fuera')
  })
  test('a better outcome can still be negative', () => {
    const next = state()
    next.rules = [rule({ amount: 2_000_000 })]
    const change = patch({ extraMonthlyIncome: 200_000, extraMonthlyStartISO: TODAY })
    expect(insightFor(next, change).verdict).toBe('improves')
    expect(insightFor(next, change).headline).toBe('Sigues en negativo')
    const sim = resultFor('income', next, change)
    expect(sim.warning).toContain('Saldo negativo')
    expect(sim.hero.value).toBe('$200.000 más')
  })
  test('delay excludes payments on arrival day and looks only at the gap', () => {
    const next = state()
    next.rules = [
      rule(),
      rule({ id: 'salary', title: 'Nómina', kind: 'income', dayOfMonth: 2, amount: 1_000_000 }),
      rule({ id: 'bill', dayOfMonth: 9, amount: 2_000_000 }),
    ]
    const sim = resultFor(
      'income-delay',
      next,
      patch({ incomeDelay: { ruleId: 'salary', originalDateISO: '2026-01-02', delayDays: 7 } }),
    )
    expect(sim.delay?.endISO).toBe('2026-01-09')
    expect(sim.delay?.name).toBe('Nómina')
    expect(sim.hero.detail).toContain('del 5 al 8 de enero')
    expect(sim.delay?.payments.map((p) => p.ruleId)).toEqual(['rent'])
    expect(sim.hero.value).toBe('$100.000')
    expect(sim.warning).toContain('Saldo negativo')
    expect(sim.points.length).toBe(13)
  })
  test('targeted principal includes the one-off payment and excludes other debts', () => {
    const next = state()
    next.debts = [debt(), { ...debt(), id: 'other', balance: 5_000_000 }]
    const sim = resultFor(
      'debt',
      next,
      patch({
        extraDebtTargetId: 'card',
        extraDebtOneTimePayment: 250_000,
        extraDebtMonthlyPayment: 100_000,
      }),
    )
    expect(sim.overlay.capital).toBe(true)
    expect(sim.debt?.paidOff).toBe(true)
    expect(sim.debt?.fullPoints.length).toBeGreaterThan(sim.points.length)
    expect(sim.debt?.fullSimulatedPoints.at(-1)?.total).toBe(0)
    expect(sim.points[0]?.total).toBe(1_000_000)
    expect(sim.simulatedPoints[0]?.total).toBe(750_000)
    expect(sim.points.at(-1)?.total).toBe(0)
    expect(sim.points.length).toBeGreaterThan(30)
    expect(sim.hero.value).toContain('antes')
    expect(sim.overlay.markers.length).toBe(2)
  })
  test('expenses and financing use different distributions', () => {
    const next = state()
    next.rules = [rule({ kind: 'income', amount: 700_000 })]
    const expense = resultFor('expense', next, patch({ extraMonthlyExpense: 280_000 }))
    expect(expense.distribution?.rightAmount).toBe(420_000)
    const finance = resultFor(
      'financing',
      next,
      patch({
        newDebt: {
          name: 'Compra',
          principal: 2_000_000,
          annualRateEA: 0.24,
          termMonths: 12,
          startDateISO: TODAY,
        },
      }),
    )
    expect(finance.distribution?.rightAmount).toBe(242_860)
    expect(finance.hero.value).toBe('$186.905')
    expect(finance.warning).toBeUndefined()
    const late = resultFor(
      'financing',
      next,
      patch({
        newDebt: {
          name: 'Compra',
          principal: 2_000_000,
          annualRateEA: 0.24,
          termMonths: 12,
          startDateISO: '2026-02-02',
        },
      }),
    )
    expect(late.warning).toContain('fuera del periodo')
  })
  test('adjustment and combined changes use their actual closing deltas', () => {
    const next = state()
    next.rules = [rule()]
    const adjusted = resultFor(
      'adjust-rule',
      next,
      patch({ ruleAdjustments: { rent: { active: false } } }),
    )
    expect(adjusted.hero.value).toBe('$600.000')
    const combined = resultFor(
      'custom',
      next,
      patch({
        oneTimeDeltaToday: -200_000,
        extraMonthlyIncome: 150_000,
        extraMonthlyStartISO: TODAY,
      }),
    )
    expect(combined.hero.value).toBe('$50.000 menos')
  })
})

describe('buildScenarioInsight', () => {
  test('reports the actual minimum date even when the first breach was earlier', () => {
    const next = state()
    next.rules = [rule()]
    const result = insightFor(next, patch({ oneTimeDeltaToday: -700_000 }))
    expect(result.firstBreach.scenario?.dateISO).toBe(TODAY)
    expect(result.margin.scenarioDateISO).toBe('2026-01-05')
    expect(result.detail).toContain('5 Ene 2026')
  })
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
