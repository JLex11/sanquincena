import './mockNitro'
import { describe, expect, test } from 'bun:test'
import type { AnswerDebtRow } from '../../../../../domain/chat/query/types'
import type { Debt } from '../../../../../domain/types'

const {
  EXTRA_PAYMENT_PRESETS,
  extraPaymentInterestLabel,
  extraPaymentMonthsLabel,
  simulateExtraPaymentForAnswer,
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
