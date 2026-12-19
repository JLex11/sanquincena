import { describe, expect, test } from 'bun:test'
import type { SimulationParams } from '../../../../../domain/chat/query/types'
import type { Debt } from '../../../../../domain/types'
import {
  computeWhatIfResult,
  simulationMonthsLabel,
  simulationPresetAmounts,
  suggestedSimulationMax,
} from '../simulationModel'

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'debt-1',
    name: 'Tarjeta',
    kind: 'credit_card',
    balance: 2_000_000,
    monthlyPayment: 250_000,
    annualRateEA: 0.28,
    cutoffDay: 15,
    paymentDay: 20,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

const baseParams: SimulationParams = {
  mode: 'expense',
  initialAmount: 300_000,
  availableBefore: 1_000_000,
  daysUntilNextPayday: 10,
  estimatedCycle: false,
  periodLabel: 'Hasta el 28 dic',
  category: 'Comida',
}

describe('suggestedSimulationMax', () => {
  test('scales from both initial amount and available balance', () => {
    expect(suggestedSimulationMax(baseParams)).toBe(1_250_000)
    expect(suggestedSimulationMax({ ...baseParams, initialAmount: 1_000_000 })).toBe(2_000_000)
    expect(
      suggestedSimulationMax({ mode: 'expense', initialAmount: 10_000, availableBefore: 0 }),
    ).toBe(200_000)
  })
})

describe('simulationPresetAmounts', () => {
  test('builds sorted unique presets around the initial amount', () => {
    expect(simulationPresetAmounts(baseParams)).toEqual([150_000, 300_000, 600_000])
    expect(simulationPresetAmounts({ ...baseParams, initialAmount: 0 })).toEqual([
      50_000, 100_000, 200_000,
    ])
  })
})

describe('computeWhatIfResult', () => {
  test('recomputes remaining balance and daily allowance for expense and income', () => {
    const expense = computeWhatIfResult(baseParams, 400_000, 'expense')
    expect(expense.scenarioTitle).toBe('Si gastas $400.000 en comida')
    expect(expense.remaining).toBe(600_000)
    expect(expense.signedDelta).toBe(-400_000)
    expect(expense.dailyPerDay).toBe(60_000)
    expect(expense.tone).toBe('positive')

    const income = computeWhatIfResult(baseParams, 400_000, 'income')
    expect(income.scenarioTitle).toBe('Si recibes $400.000')
    expect(income.remaining).toBe(1_400_000)
    expect(income.signedDelta).toBe(400_000)
    expect(income.dailyPerDay).toBe(140_000)
    expect(income.tone).toBe('positive')
  })

  test('switches to negative tone and hides daily allowance when below zero', () => {
    const deficit = computeWhatIfResult(baseParams, 1_250_000, 'expense')
    expect(deficit.remaining).toBe(-250_000)
    expect(deficit.dailyPerDay).toBeNull()
    expect(deficit.tone).toBe('negative')
    expect(deficit.explanation).toContain('$250.000')
  })

  test('omits daily allowance for estimated cycles', () => {
    const result = computeWhatIfResult({ ...baseParams, estimatedCycle: true }, 200_000, 'expense')
    expect(result.dailyPerDay).toBeNull()
  })

  test('computes scoped debt impact in debt_payment mode', () => {
    const params: SimulationParams = {
      mode: 'debt_payment',
      initialAmount: 200_000,
      availableBefore: 1_000_000,
      debtId: 'debt-1',
      debtName: 'Tarjeta',
      scopedToDebt: true,
    }
    const debts = [makeDebt(), makeDebt({ id: 'debt-2', name: 'Otro', balance: 5_000_000 })]
    const result = computeWhatIfResult(params, 200_000, 'debt_payment', debts, '2026-12-09')
    expect(result.scenarioTitle).toBe('Si pagas $200.000 extra a Tarjeta')
    expect(result.remaining).toBe(800_000)
    expect(result.debtImpact).toBeDefined()
    expect(result.debtImpact?.interestSaved).toBeGreaterThan(0)
    expect(result.debtImpact?.monthsSaved).toBeGreaterThan(0)
    expect(result.debtImpact?.payoffDateISO).not.toBeNull()
    expect(simulationMonthsLabel(result.debtImpact!)).toContain('mes')

    const zero = computeWhatIfResult(params, 0, 'debt_payment', debts, '2026-12-09')
    expect(zero.debtImpact).toBeUndefined()
    expect(zero.explanation).toContain('Mueve el deslizador')
  })
})
