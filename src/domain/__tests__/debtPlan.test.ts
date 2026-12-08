import { describe, expect, test } from 'bun:test'
import { addMonthsClamped, buildDebtPlan } from '../debtPlan'
import type { Debt } from '../types'

function debt(overrides: Partial<Debt> & Pick<Debt, 'id' | 'name'>): Debt {
  return {
    kind: 'loan',
    balance: 1_000_000,
    monthlyPayment: 100_000,
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

describe('debtPlan', () => {
  test('adds months clamping the day', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsClamped('2026-12-15', 1)).toBe('2027-01-15')
    expect(addMonthsClamped('2026-03-15', 12)).toBe('2027-03-15')
  })

  test('orders avalanche by rate and snowball by balance', () => {
    const debts = [
      debt({
        id: 'a',
        name: 'Tarjeta',
        balance: 2_000_000,
        annualRateEA: 0.3,
        monthlyPayment: 200_000,
      }),
      debt({ id: 'b', name: 'Moto', balance: 800_000, annualRateEA: 0.2, monthlyPayment: 100_000 }),
    ]
    const avalanche = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 100_000,
      todayISO: '2026-03-10',
    })
    expect(avalanche.items.map((item) => item.debtId)).toEqual(['a', 'b'])
    expect(avalanche.targetDebtId).toBe('a')

    const snowball = buildDebtPlan(debts, {
      strategy: 'snowball',
      extraMonthly: 100_000,
      todayISO: '2026-03-10',
    })
    expect(snowball.items.map((item) => item.debtId)).toEqual(['b', 'a'])
    expect(snowball.targetDebtId).toBe('b')
  })

  test('extra payments shorten the plan and save interest', () => {
    const debts = [
      debt({
        id: 'a',
        name: 'Tarjeta',
        balance: 3_000_000,
        annualRateEA: 0.28,
        monthlyPayment: 300_000,
      }),
    ]
    const base = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-03-10',
    })
    const extra = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 300_000,
      todayISO: '2026-03-10',
    })
    expect(base.months).not.toBeNull()
    expect(extra.months).not.toBeNull()
    expect(extra.months!).toBeLessThan(base.months!)
    expect(extra.interestSaved).toBeGreaterThan(0)
    expect(extra.debtFreeDateISO! < base.debtFreeDateISO!).toBe(true)
  })

  test('flags a debt whose payment cannot cover interest', () => {
    const plan = buildDebtPlan(
      [
        debt({
          id: 'a',
          name: 'Gota a gota',
          balance: 1_000_000,
          annualRateEA: 1.2,
          monthlyPayment: 10_000,
        }),
      ],
      { strategy: 'avalanche', extraMonthly: 0, todayISO: '2026-03-10' },
    )
    expect(plan.months).toBeNull()
    expect(plan.debtFreeDateISO).toBeNull()
    expect(plan.stuckDebtIds).toContain('a')
  })

  test('computes the debt-to-income signal and ignores settled debts', () => {
    const plan = buildDebtPlan(
      [
        debt({ id: 'a', name: 'Tarjeta', balance: 2_000_000, monthlyPayment: 250_000 }),
        debt({ id: 'b', name: 'Pagada', balance: 0, monthlyPayment: 100_000 }),
      ],
      {
        strategy: 'avalanche',
        extraMonthly: 0,
        monthlyIncome: 2_000_000,
        todayISO: '2026-03-10',
      },
    )
    expect(plan.monthlyCommitted).toBe(250_000)
    expect(plan.debtToIncomeRatio).toBe(0.125)
    expect(plan.items).toHaveLength(1)
  })

  test('returns an empty plan when there is nothing to pay', () => {
    const plan = buildDebtPlan([], {
      strategy: 'snowball',
      extraMonthly: 100_000,
      todayISO: '2026-03-10',
    })
    expect(plan.months).toBe(0)
    expect(plan.debtFreeDateISO).toBe('2026-03-10')
    expect(plan.items).toEqual([])
    expect(plan.stuckDebtIds).toEqual([])
  })
})
