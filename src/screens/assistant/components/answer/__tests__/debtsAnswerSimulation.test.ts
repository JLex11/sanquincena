import './mockNitro'
import { describe, expect, test } from 'bun:test'
import type { AnswerDebtRow } from '../../../../../domain/chat/query/types'
import type { Debt } from '../../../../../domain/types'

const {
  EXTRA_PAYMENT_PRESETS,
  extraPaymentInterestLabel,
  extraPaymentMonthsLabel,
  simulateDebtAnswerScenario,
  simulateExtraPaymentForAnswer,
  singleDebtInstallmentSplit,
  suggestedExtraPaymentMax,
} = await import('../DebtsAnswer')

function makeRow(overrides: Partial<AnswerDebtRow> = {}): AnswerDebtRow {
  return {
    debtId: 'debt-1',
    name: 'Tarjeta',
    balance: 1_000_000,
    monthlyPayment: 100_000,
    ...overrides,
  }
}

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

describe('extra payment presets', () => {
  test('offers +50k, +100k and +200k chips', () => {
    expect(EXTRA_PAYMENT_PRESETS).toEqual([50_000, 100_000, 200_000])
  })
})

describe('simulateExtraPaymentForAnswer', () => {
  test('returns null without rows or a positive extra amount', () => {
    expect(simulateExtraPaymentForAnswer([], 50_000)).toBeNull()
    expect(simulateExtraPaymentForAnswer([makeRow()], 0)).toBeNull()
    expect(simulateExtraPaymentForAnswer([makeRow()], Number.NaN)).toBeNull()
    expect(simulateExtraPaymentForAnswer([makeRow({ balance: 0 })], 50_000)).toBeNull()
  })

  test('uses the full plan when debt records are available', () => {
    const rows = [makeRow()]
    const impact = simulateExtraPaymentForAnswer(rows, 100_000, [makeDebt()], '2026-12-09')

    expect(impact).not.toBeNull()
    expect(impact?.estimated).toBe(false)
    expect(impact?.extraAmount).toBe(100_000)
    expect(impact?.monthsSaved).toBeGreaterThan(0)
    expect(impact?.interestSaved).toBeGreaterThan(0)
    expect(impact?.simulatedMonths).toBeGreaterThan(0)
  })

  test('ignores debt records that are not part of the answer rows', () => {
    const rowsOnly = simulateExtraPaymentForAnswer([makeRow()], 100_000)
    const withUnrelated = simulateExtraPaymentForAnswer(
      [makeRow()],
      100_000,
      [makeDebt({ id: 'other-debt', balance: 9_000_000 })],
      '2026-12-09',
    )

    expect(withUnrelated).toEqual(rowsOnly)
  })

  test('falls back to balance and monthly payment without full debt data', () => {
    const impact = simulateExtraPaymentForAnswer([makeRow()], 100_000)

    expect(impact).toEqual({
      extraAmount: 100_000,
      monthsSaved: 5,
      interestSaved: null,
      simulatedMonths: 5,
      estimated: true,
    })
  })

  test('does not invent a horizon when the current payment is zero', () => {
    const impact = simulateExtraPaymentForAnswer(
      [makeRow({ balance: 1_000_000, monthlyPayment: 0 })],
      100_000,
    )

    expect(impact).toEqual({
      extraAmount: 100_000,
      monthsSaved: null,
      interestSaved: null,
      simulatedMonths: null,
      estimated: true,
    })
  })

  test('rounds and clamps invalid extra amounts', () => {
    const impact = simulateExtraPaymentForAnswer([makeRow()], 99_999.6)
    expect(impact?.extraAmount).toBe(100_000)
  })
})

describe('extra payment labels', () => {
  test('describes the months saved', () => {
    expect(
      extraPaymentMonthsLabel({
        extraAmount: 50_000,
        monthsSaved: null,
        interestSaved: null,
        simulatedMonths: null,
        estimated: false,
      }),
    ).toBe('No estimable')
    expect(
      extraPaymentMonthsLabel({
        extraAmount: 50_000,
        monthsSaved: 0,
        interestSaved: null,
        simulatedMonths: 10,
        estimated: false,
      }),
    ).toBe('Sin reducción')
    expect(
      extraPaymentMonthsLabel({
        extraAmount: 50_000,
        monthsSaved: 1,
        interestSaved: null,
        simulatedMonths: 9,
        estimated: false,
      }),
    ).toBe('1 mes menos')
    expect(
      extraPaymentMonthsLabel({
        extraAmount: 50_000,
        monthsSaved: 3,
        interestSaved: null,
        simulatedMonths: 7,
        estimated: false,
      }),
    ).toBe('3 meses menos')
  })

  test('describes interest savings and the missing-data case', () => {
    expect(
      extraPaymentInterestLabel({
        extraAmount: 50_000,
        monthsSaved: 1,
        interestSaved: 25_000,
        simulatedMonths: 9,
        estimated: false,
      }),
    ).toBe('$25.000 menos')
    expect(
      extraPaymentInterestLabel({
        extraAmount: 50_000,
        monthsSaved: 1,
        interestSaved: null,
        simulatedMonths: 9,
        estimated: true,
      }),
    ).toBe('Requiere datos completos')
    expect(
      extraPaymentInterestLabel({
        extraAmount: 50_000,
        monthsSaved: 1,
        interestSaved: 0,
        simulatedMonths: 9,
        estimated: false,
      }),
    ).toBe('Sin ahorro')
  })
})

describe('suggestedExtraPaymentMax', () => {
  test('adapts the suggested ceiling to the selected debt balance and payment', () => {
    const rows = [
      makeRow({ debtId: 'small', balance: 120_000, monthlyPayment: 60_000 }),
      makeRow({ debtId: 'large', balance: 3_000_000, monthlyPayment: 300_000 }),
    ]
    expect(suggestedExtraPaymentMax(rows, 'small')).toBe(120_000)
    expect(suggestedExtraPaymentMax(rows, 'large')).toBe(1_500_000)
    expect(suggestedExtraPaymentMax(rows)).toBe(1_560_000)
    expect(suggestedExtraPaymentMax([])).toBe(EXTRA_PAYMENT_PRESETS[2])
  })
})

describe('simulateDebtAnswerScenario', () => {
  test('returns payoff date, monthly commitment, and honors strategy and target debt', () => {
    const rows = [
      makeRow({ debtId: 'card', name: 'Tarjeta', balance: 2_000_000, monthlyPayment: 200_000 }),
      makeRow({ debtId: 'loan', name: 'Préstamo', balance: 800_000, monthlyPayment: 150_000 }),
    ]
    const debts = [
      makeDebt({
        id: 'card',
        name: 'Tarjeta',
        balance: 2_000_000,
        monthlyPayment: 200_000,
        annualRateEA: 0.32,
      }),
      makeDebt({
        id: 'loan',
        name: 'Préstamo',
        kind: 'loan',
        balance: 800_000,
        monthlyPayment: 150_000,
        annualRateEA: 0.12,
        cutoffDay: undefined,
      }),
    ]

    const avalanche = simulateDebtAnswerScenario(rows, 200_000, debts, '2026-12-09', {
      strategy: 'avalanche',
    })
    const snowball = simulateDebtAnswerScenario(rows, 200_000, debts, '2026-12-09', {
      strategy: 'snowball',
    })
    const targeted = simulateDebtAnswerScenario(rows, 200_000, debts, '2026-12-09', {
      targetDebtId: 'loan',
    })

    expect(avalanche?.payoffDateISO).not.toBeNull()
    expect(avalanche?.monthlyCommitted).toBe(350_000)
    expect(avalanche?.strategy).toBe('avalanche')
    expect(snowball?.strategy).toBe('snowball')
    expect((avalanche?.impact.interestSaved ?? 0) >= (snowball?.impact.interestSaved ?? 0)).toBe(
      true,
    )
    expect(targeted?.targetDebtId).toBe('loan')
    expect(targeted?.monthlyCommitted).toBe(150_000)
    expect(targeted?.impact.estimated).toBe(false)
  })

  test('computes fallback payoff date when only answer rows exist', () => {
    const scenario = simulateDebtAnswerScenario(
      [makeRow({ balance: 1_000_000, monthlyPayment: 100_000 })],
      100_000,
      undefined,
      '2026-12-09',
    )
    expect(scenario?.impact.estimated).toBe(true)
    expect(scenario?.impact.simulatedMonths).toBe(5)
    expect(scenario?.payoffDateISO).toBe('2027-05-09')
    expect(scenario?.monthlyCommitted).toBe(100_000)
  })

  test('returns null when targetDebtId does not match any active row', () => {
    expect(
      simulateDebtAnswerScenario([makeRow({ debtId: 'a' })], 50_000, undefined, '2026-12-09', {
        targetDebtId: 'missing',
      }),
    ).toBeNull()
  })
})

describe('singleDebtInstallmentSplit', () => {
  test('splits monthly payment into interest and principal using EA rate', () => {
    const split = singleDebtInstallmentSplit(
      makeDebt({ balance: 2_000_000, monthlyPayment: 250_000, annualRateEA: 0.28 }),
    )
    expect(split).not.toBeNull()
    if (!split) return
    expect(split.interest).toBeGreaterThan(0)
    expect(split.principal).toBeGreaterThan(0)
    expect(split.interest + split.principal).toBe(250_000)
    expect(split.interestPercent + split.principalPercent).toBe(100)
  })

  test('caps interest at payment when balance makes monthly interest exceed payment', () => {
    const split = singleDebtInstallmentSplit(
      makeDebt({ balance: 50_000_000, monthlyPayment: 100_000, annualRateEA: 0.3 }),
    )
    expect(split).toEqual({
      interest: 100_000,
      principal: 0,
      total: 100_000,
      interestPercent: 100,
      principalPercent: 0,
    })
  })

  test('returns null for zero rate or inactive debts', () => {
    expect(singleDebtInstallmentSplit(makeDebt({ annualRateEA: 0 }))).toBeNull()
    expect(singleDebtInstallmentSplit(makeDebt({ active: false }))).toBeNull()
  })
})
