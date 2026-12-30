import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule } from '../amortization'
import { createEmptyFinancialState } from '../backup'
import { recordDebtInstallment, reverseDebtInstallment } from '../debtPayment'
import { buildDebtPlan } from '../debtPlan'
import { projectCashFlow } from '../projection'
import type { Debt } from '../types'

const TODAY = '2026-01-01'
const options = { strategy: 'avalanche' as const, extraMonthly: 0, todayISO: TODAY }
const feeCases: [string, Partial<Debt>, number][] = [
  ['management', { monthlyManagementFee: 25_000 }, 25_000],
  ['insurance', { monthlyInsuranceFee: 5_000 }, 5_000],
  ['both', { monthlyManagementFee: 25_000, monthlyInsuranceFee: 5_000 }, 30_000],
]

function loan(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'loan',
    name: 'Préstamo',
    kind: 'loan',
    balance: 1_000_000,
    monthlyPayment: 250_000,
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 15,
    scheduleStartDateISO: TODAY,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

function installmentCard(overrides: Partial<Debt> = {}): Debt {
  return loan({
    id: 'card',
    name: 'Tarjeta',
    kind: 'credit_card',
    monthlyPayment: 0,
    paymentStrategy: 'minimum_estimated',
    installmentPlans: [
      {
        id: 'purchase',
        title: 'Compra',
        category: 'Compras',
        purchaseDateISO: '2025-12-20',
        firstDueDateISO: '2026-01-15',
        principalAmount: 1_000_000,
        remainingPrincipal: 1_000_000,
        installmentsTotal: 4,
        installmentsPaid: 0,
        interestFree: true,
      },
    ],
    ...overrides,
  })
}

function compare(debt: Debt) {
  const state = createEmptyFinancialState(TODAY)
  state.debts = [debt]
  const schedule = generateDebtSchedule(debt, TODAY)
  const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 120 })
  const events = projection.timelineEvents.filter((event) => event.source === 'debt')
  const plan = buildDebtPlan([debt], options)
  return { schedule, events, plan }
}

describe('debt plan cross-engine: cash, principal and recurring fees', () => {
  test('interest is not principal or a fee: schedule and projection agree on each component', () => {
    const debt = loan({
      annualRateEA: 0.24,
      monthlyManagementFee: 25_000,
      monthlyInsuranceFee: 5_000,
    })
    const { schedule, events, plan } = compare(debt)
    const row = schedule.rows[0]!
    const event = events[0]!
    expect(row.interest).toBeGreaterThan(0)
    expect(row.principal + row.interest).toBe(debt.monthlyPayment)
    expect(row.payment).toBe(row.principal + row.interest + 30_000)
    expect(event.amount).toBe(-row.payment)
    expect(event.principalAmount).toBe(row.principal)
    expect(event.interestAmount).toBe(row.interest)
    expect(plan.monthlyCommitted).toBe(280_000)
  })

  test.each(feeCases)(
    'loan %s: fees increase cash commitment without reducing capital',
    (_name, fees, totalFee) => {
      const base = compare(loan())
      const withFees = compare(loan(fees))
      expect(withFees.schedule.payoffMonths).toBe(4)
      expect(withFees.events).toHaveLength(4)
      for (let i = 0; i < 4; i++) {
        const row = withFees.schedule.rows[i]!
        const baseRow = base.schedule.rows[i]!
        expect(row.principal).toBe(250_000)
        expect(row.endingBalance).toBe(baseRow.endingBalance)
        expect(row.payment).toBe(baseRow.payment + totalFee)
        expect(withFees.events[i]!.amount).toBe(-row.payment)
        expect(withFees.events[i]!.principalAmount).toBe(row.principal)
      }
      expect(withFees.plan.monthlyCommitted).toBe(base.plan.monthlyCommitted + totalFee)
      expect(withFees.plan.monthlyCommitted).toBe(250_000 + totalFee)
      expect(withFees.schedule.rows[0]!.payment).toBe(withFees.plan.monthlyCommitted)
      expect(withFees.plan.months).toBe(base.plan.months)
      expect(withFees.plan.debtFreeDateISO).toBe(withFees.schedule.rows[3]!.dateISO)
    },
  )

  test('variable card: fee-inclusive cash does not accelerate principal payoff', () => {
    const base = compare(installmentCard())
    const withFees = compare(
      installmentCard({ monthlyManagementFee: 150_000, monthlyInsuranceFee: 100_000 }),
    )
    expect(base.schedule.payoffMonths).toBe(4)
    expect(base.plan.months).toBe(4)
    expect(base.plan.monthlyCommitted).toBe(250_000)
    expect(withFees.schedule.payoffMonths).toBe(4)
    expect(withFees.events).toHaveLength(4)
    for (let i = 0; i < 4; i++) {
      const row = withFees.schedule.rows[i]!
      expect(row.principal).toBe(250_000)
      expect(row.interest).toBe(0)
      expect(row.payment).toBe(500_000)
      expect(withFees.events[i]!.amount).toBe(-row.payment)
      expect(withFees.events[i]!.principalAmount).toBe(row.principal)
    }
    expect(withFees.plan.monthlyCommitted).toBe(500_000)
    expect(withFees.plan.months).toBe(4)
    expect(withFees.plan.totalPrincipal).toBe(1_000_000)
    expect(withFees.plan.totalInterest).toBe(0)
  })

  test('loan cash commitment includes insurance and management with extra and interest', () => {
    const withoutFees = loan({ annualRateEA: 0.24 })
    const withFees = loan({
      annualRateEA: 0.24,
      monthlyManagementFee: 25_000,
      monthlyInsuranceFee: 5_000,
    })
    const extraOptions = { ...options, extraMonthly: 100_000, monthlyIncome: 1_000_000 }
    const base = buildDebtPlan([withoutFees], extraOptions)
    const plan = buildDebtPlan([withFees], extraOptions)
    expect(plan.monthlyCommitted).toBe(280_000)
    expect(plan.debtToIncomeRatio).toBeCloseTo(0.28)
    expect(plan.items[0]!.monthlyPayment).toBe(280_000)
    expect(plan.months).toBe(base.months)
    expect(plan.totalInterest).toBeCloseTo(base.totalInterest)
    expect(plan.totalPrincipal).toBe(1_000_000)
  })

  test('variable card extra pays principal once and never treats fees as extra', () => {
    const card = installmentCard({ monthlyManagementFee: 150_000, monthlyInsuranceFee: 100_000 })
    const plan = buildDebtPlan([card], { ...options, extraMonthly: 250_000 })
    expect(plan.monthlyCommitted).toBe(500_000)
    expect(plan.items[0]!.monthlyPayment).toBe(500_000)
    expect(plan.months).toBe(2)
    expect(plan.debtFreeDateISO).toBe('2026-02-15')
    expect(plan.totalInterest).toBe(0)
  })

  test('recordDebtInstallment separates monthly fees on full, partial and final payments', () => {
    const withFees = loan({
      monthlyPayment: 200_000,
      annualRateEA: 0.24,
      monthlyManagementFee: 30_000,
      monthlyInsuranceFee: 10_000,
    })
    const state = { ...createEmptyFinancialState(TODAY), debts: [withFees] }
    const row = generateDebtSchedule(withFees, TODAY, 1).rows[0]!
    expect(row.payment).toBe(240_000)
    const full = recordDebtInstallment(state, 'loan', TODAY, 'pay-full')
    if (!full.ok) throw new Error(full.error)
    const paidDebt = full.state.debts[0]!
    expect(paidDebt.balance).toBe(row.endingBalance)
    expect(paidDebt.payments?.[0]?.principal).toBe(row.principal)

    // Partial payment must not double-charge monthly fees on the remaining installment.
    const zeroRate = loan({
      monthlyPayment: 200_000,
      annualRateEA: 0,
      monthlyManagementFee: 30_000,
      monthlyInsuranceFee: 10_000,
    })
    const partialState = { ...createEmptyFinancialState(TODAY), debts: [zeroRate] }
    const partial = recordDebtInstallment(
      partialState,
      'loan',
      TODAY,
      'pay-part',
      undefined,
      true,
      100_000,
    )
    if (!partial.ok) throw new Error(partial.error)
    const nextRow = generateDebtSchedule(
      partial.state.debts[0]!,
      partial.state.debts[0]!.scheduleStartDateISO!,
      1,
    ).rows[0]!
    expect(nextRow.payment).toBe(140_000)

    // Final installment with customAmount including fees must settle cleanly without remaining partial.
    const last = loan({
      balance: 100_000,
      monthlyPayment: 200_000,
      annualRateEA: 0,
      monthlyManagementFee: 30_000,
    })
    const lastState = { ...createEmptyFinancialState(TODAY), debts: [last] }
    const finalRes = recordDebtInstallment(
      lastState,
      'loan',
      TODAY,
      'pay-last',
      undefined,
      true,
      130_000,
    )
    if (!finalRes.ok) throw new Error(finalRes.error)
    expect(finalRes.state.debts[0]!.balance).toBe(0)
    expect(finalRes.state.debts[0]!.payments?.[0]?.remainingInstallment).toBeUndefined()
  })

  test('reverseDebtInstallment restores installmentsPaid after surplus pays off a future plan', () => {
    const card: Debt = {
      id: 'card-future',
      name: 'Tarjeta',
      kind: 'credit_card',
      balance: 700_000,
      monthlyPayment: 100_000,
      annualRateEA: 0,
      cutoffDay: 1,
      paymentDay: 15,
      scheduleStartDateISO: '2026-03-01',
      extraPayments: [],
      active: true,
      installmentPlans: [
        {
          id: 'plan-1',
          title: 'Portátil',
          category: 'Tecnología',
          purchaseDateISO: '2026-03-01',
          firstDueDateISO: '2026-04-15',
          principalAmount: 600_000,
          remainingPrincipal: 600_000,
          installmentsTotal: 6,
          installmentsPaid: 0,
          interestFree: true,
        },
      ],
    }
    const state = { ...createEmptyFinancialState('2026-03-15'), debts: [card] }
    const paid = recordDebtInstallment(
      state,
      'card-future',
      '2026-03-15',
      'pay-surplus',
      undefined,
      true,
      700_000,
    )
    if (!paid.ok) throw new Error(paid.error)
    expect(paid.state.debts[0]!.installmentPlans?.[0]?.installmentsPaid).toBe(6)

    const undone = reverseDebtInstallment(paid.state, 'card-future', '2026-03-16', 'pay-surplus')
    if (!undone.ok) throw new Error(undone.error)
    expect(undone.state.debts[0]!.installmentPlans?.[0]?.installmentsPaid).toBe(0)
    expect(undone.state.debts[0]!.installmentPlans?.[0]?.remainingPrincipal).toBe(600_000)
  })
})
