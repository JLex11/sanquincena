import { describe, expect, test } from 'bun:test'
import {
  generateDebtSchedule,
  hasOverdueDebtInstallment,
  simulateExtraDebtPayment,
} from '../amortization'
import type { Debt } from '../types'

function makeTestDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'd-test',
    name: 'Préstamo prueba',
    kind: 'loan',
    balance: 2_400_000,
    monthlyPayment: 450_000,
    annualRateEA: 0.28,
    cutoffDay: 20,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

describe('generateDebtSchedule', () => {
  test('detects unpaid earlier installments before applying an extra payment today', () => {
    const debt = makeTestDebt({ paymentDay: 31 })
    expect(hasOverdueDebtInstallment(debt, '2026-01-01', '2026-01-30')).toBe(false)
    expect(hasOverdueDebtInstallment(debt, '2026-01-01', '2026-01-31')).toBe(false)
    expect(hasOverdueDebtInstallment(debt, '2026-01-01', '2026-02-01')).toBe(true)
    expect(hasOverdueDebtInstallment(debt, '2026-02-01', '2026-02-28')).toBe(false)
    expect(hasOverdueDebtInstallment(debt, '2026-02-01', '2026-03-01')).toBe(true)
    expect(hasOverdueDebtInstallment({ ...debt, balance: 0 }, '2026-01-01', '2026-03-01')).toBe(
      false,
    )
  })
  test('computes capital vs interest split, caps final installment, and stops at $0', () => {
    const debt = makeTestDebt()
    const res = generateDebtSchedule(debt, '2026-01-01')

    expect(res.negativeAmortization).toBe(false)
    expect(res.payoffMonths).toBe(6)
    expect(res.rows).toHaveLength(6)
    expect(res.totalInterest).toBe(171_044)

    const last = res.rows[5]!
    expect(last.endingBalance).toBe(0)
    expect(last.payment).toBe(last.startingBalance + last.interest)
    expect(last.payment).toBeLessThan(debt.monthlyPayment)
  })

  test('returns empty schedule with payoffMonths 0 when balance is 0', () => {
    const res = generateDebtSchedule(makeTestDebt({ balance: 0 }), '2026-01-01')
    expect(res.rows).toEqual([])
    expect(res.payoffMonths).toBe(0)
    expect(res.totalInterest).toBe(0)
    expect(res.negativeAmortization).toBe(false)
  })

  test('handles 0% E.A. without rounding errors or interest', () => {
    const res = generateDebtSchedule(
      makeTestDebt({ balance: 1_500_000, monthlyPayment: 500_000, annualRateEA: 0 }),
      '2026-01-01',
    )
    expect(res.payoffMonths).toBe(3)
    expect(res.totalInterest).toBe(0)
    expect(res.rows.every((r) => r.interest === 0 && r.principal === 500_000)).toBe(true)
  })

  test('detects negative amortization and caps at horizon without infinite loop', () => {
    const res = generateDebtSchedule(
      makeTestDebt({ balance: 5_000_000, monthlyPayment: 50_000, annualRateEA: 0.36 }),
      '2026-01-01',
      12,
    )
    expect(res.negativeAmortization).toBe(true)
    expect(res.payoffMonths).toBeNull()
    expect(res.rows).toHaveLength(12)
    expect(res.rows[11]!.endingBalance).toBeGreaterThan(5_000_000)
  })

  test('advances first payment month when startDateISO is past paymentDay and clamps day 31', () => {
    const res = generateDebtSchedule(
      makeTestDebt({
        balance: 1_000_000,
        monthlyPayment: 500_000,
        annualRateEA: 0,
        paymentDay: 31,
      }),
      '2026-01-20',
    )
    expect(res.rows.map((r) => r.dateISO)).toEqual(['2026-01-31', '2026-02-28'])

    const afterDay = generateDebtSchedule(
      makeTestDebt({
        balance: 1_000_000,
        monthlyPayment: 500_000,
        annualRateEA: 0,
        paymentDay: 10,
      }),
      '2026-01-15',
    )
    expect(afterDay.rows.map((r) => r.dateISO)).toEqual(['2026-02-10', '2026-03-10'])
  })
})

describe('simulateExtraDebtPayment', () => {
  test('does not present the horizon as a payoff or finite total savings for negative amortization', () => {
    const debt = makeTestDebt({ balance: 1_000_000, monthlyPayment: 1_000, annualRateEA: 0.3 })
    const sim = simulateExtraDebtPayment(debt, 500_000, '2026-01-01')
    expect(sim.horizonMonths).toBe(600)
    expect(sim.baselineMonths).toBeNull()
    expect(sim.simulatedMonths).toBeNull()
    expect(sim.monthsSaved).toBeNull()
    expect(sim.baselineInterest).toBeNull()
    expect(sim.simulatedInterest).toBeNull()
    expect(sim.interestSaved).toBeNull()
  })

  test('reports an achievable simulated payoff without claiming total savings when baseline exceeds the horizon', () => {
    const debt = makeTestDebt({ balance: 1_000_000, monthlyPayment: 1_000, annualRateEA: 0 })
    const sim = simulateExtraDebtPayment(debt, 800_000, '2026-01-01')
    expect(sim.baselineMonths).toBeNull()
    expect(sim.simulatedMonths).toBe(200)
    expect(sim.monthsSaved).toBeNull()
    expect(sim.baselineInterest).toBeNull()
    expect(sim.simulatedInterest).toBe(0)
    expect(sim.interestSaved).toBeNull()
  })

  test('does not invent a payoff when no extra payment is entered', () => {
    const debt = makeTestDebt({ balance: 1_000_000, monthlyPayment: 1_000, annualRateEA: 0 })
    const sim = simulateExtraDebtPayment(debt, 0, '2026-01-01')
    expect(sim.baselineMonths).toBeNull()
    expect(sim.simulatedMonths).toBeNull()
    expect(sim.monthsSaved).toBeNull()
    expect(sim.interestSaved).toBeNull()
  })
  test('calculates monthsSaved and interestSaved for valid extra payment', () => {
    const debt = makeTestDebt()
    const sim = simulateExtraDebtPayment(debt, 900_000, '2026-01-01')
    expect(sim.cappedExtraAmount).toBe(900_000)
    expect(sim.baselineMonths).toBe(6)
    expect(sim.simulatedMonths).toBe(4)
    expect(sim.monthsSaved).toBe(2)
    expect(sim.interestSaved).toBe(99_294)
  })

  test('caps extra principal to remaining debt balance', () => {
    const debt = makeTestDebt({ balance: 1_200_000 })
    const sim = simulateExtraDebtPayment(debt, 5_000_000, '2026-01-01')
    expect(sim.cappedExtraAmount).toBe(1_200_000)
    expect(sim.simulatedMonths).toBe(0)
    expect(sim.simulatedInterest).toBe(0)
    expect(sim.monthsSaved).toBe(sim.baselineMonths)
    expect(sim.interestSaved).toBe(sim.baselineInterest)
  })

  test('applies the extra payment to installment plans, not only to the balance', () => {
    const debt = makeTestDebt({
      kind: 'credit_card',
      balance: 3_300_000,
      monthlyPayment: 200_000,
      cutoffDay: 5,
      paymentDay: 15,
      scheduleStartDateISO: '2026-01-01',
      installmentPlans: [
        {
          id: 'plan-1',
          title: 'Compra a cuotas',
          category: 'Compras',
          purchaseDateISO: '2025-12-20',
          firstDueDateISO: '2026-01-15',
          principalAmount: 2_800_000,
          remainingPrincipal: 2_800_000,
          installmentsTotal: 12,
          installmentsPaid: 0,
        },
      ],
    })
    const sim = simulateExtraDebtPayment(debt, 2_200_000, '2026-01-01')
    expect(sim.cappedExtraAmount).toBe(2_200_000)
    expect(sim.baselineInterest).not.toBeNull()
    expect(sim.simulatedInterest).not.toBeNull()
    // Reducing only `balance` would leave the plan quotas (and nearly all
    // plan interest) untouched; the payment must reach the plan principal.
    expect(sim.interestSaved ?? 0).toBeGreaterThan(100_000)
    expect(sim.simulatedInterest!).toBeLessThan(sim.baselineInterest!)
  })

  test('returns zero savings for non-positive or NaN extra payment', () => {
    const debt = makeTestDebt()
    for (const bad of [0, -100_000, Number.NaN]) {
      const sim = simulateExtraDebtPayment(debt, bad, '2026-01-01')
      expect(sim.cappedExtraAmount).toBe(0)
      expect(sim.monthsSaved).toBe(0)
      expect(sim.interestSaved).toBe(0)
    }
  })
})
