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
  test('uses actual payment days, including next month and end-of-month clamping', () => {
    const single = debt({ id: 'a', name: 'Crédito', balance: 300_000, paymentDay: 31 })
    const plan = buildDebtPlan([single], {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-02-15',
    })
    expect(plan.months).toBe(3)
    expect(plan.items[0]?.payoffDateISO).toBe('2026-04-30')
    expect(plan.debtFreeDateISO).toBe('2026-04-30')
    const next = buildDebtPlan([{ ...single, balance: 100_000, paymentDay: 5 }], {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-02-15',
    })
    expect(next.months).toBe(2)
    expect(next.debtFreeDateISO).toBe('2026-03-05')
  })

  test('reserves future loan payments and fees instead of spending them early', () => {
    const first = debt({ id: 'a', name: 'Hoy', balance: 400_000, paymentDay: 15 })
    const future = debt({
      id: 'b',
      name: 'Futura',
      balance: 400_000,
      paymentDay: 15,
      monthlyInsuranceFee: 100_000,
      scheduleStartDateISO: '2026-04-01',
    })
    const plan = buildDebtPlan([first, future], {
      strategy: 'snowball',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    expect(plan.monthlyCommitted).toBe(300_000)
    expect(plan.items.find((item) => item.debtId === 'a')?.payoffDateISO).toBe('2026-04-15')
    expect(plan.items.find((item) => item.debtId === 'b')?.payoffDateISO).toBe('2026-06-15')
  })

  test('frees fees only after settlement and pays different due dates conservatively', () => {
    const first = debt({
      id: 'a',
      name: 'Primera',
      balance: 100_000,
      paymentDay: 5,
      monthlyManagementFee: 100_000,
    })
    const second = debt({
      id: 'b',
      name: 'Segunda',
      balance: 600_000,
      paymentDay: 20,
      monthlyInsuranceFee: 50_000,
    })
    const plan = buildDebtPlan([first, second], {
      strategy: 'snowball',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    expect(plan.monthlyCommitted).toBe(350_000)
    expect(plan.items[0]?.payoffDateISO).toBe('2026-01-05')
    expect(plan.items[1]?.payoffDateISO).toBe('2026-03-20')
    expect(plan.months).toBe(3)
    const extra = buildDebtPlan([first, second], {
      strategy: 'snowball',
      extraMonthly: 100_000,
      todayISO: '2026-01-01',
    })
    expect(extra.months).toBe(2)
    expect(extra.debtFreeDateISO).toBe('2026-02-20')
  })

  test('waits for the first scheduled quota instead of charging from today', () => {
    const debts = [
      debt({
        id: 'card',
        name: 'Tarjeta',
        kind: 'credit_card',
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        scheduleStartDateISO: '2026-01-01',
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
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    // Three empty cycles (Jan–Mar), then four quotas: month 7, not month 4.
    expect(plan.monthlyCommitted).toBe(775_000)
    expect(plan.months).toBe(7)
    expect(plan.debtFreeDateISO).toBe('2026-07-15')
  })

  test('a plans-only card starting beyond the schedule scan still waits for its first due date', () => {
    const card = debt({
      id: 'future-card',
      name: 'Tarjeta futura',
      kind: 'credit_card',
      balance: 400_000,
      monthlyPayment: 0,
      annualRateEA: 0.28,
      paymentDay: 15,
      paymentStrategy: 'minimum_estimated',
      installmentPlans: [
        {
          id: 'future',
          title: 'Compra',
          category: 'Compras',
          purchaseDateISO: '2026-01-01',
          firstDueDateISO: '2029-04-15',
          principalAmount: 400_000,
          remainingPrincipal: 400_000,
          installmentsTotal: 4,
          installmentsPaid: 0,
          interestFree: true,
        },
      ],
    })
    const plan = buildDebtPlan([card], {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    expect(plan.months).toBe(43)
    expect(plan.debtFreeDateISO).toBe('2029-07-15')
    expect(plan.totalInterest).toBe(0)
    expect(plan.monthlyCommitted).toBe(100_000)
  })

  test('simulates the schedule obligation when plan principal exceeds the balance', () => {
    const debts = [
      debt({
        id: 'card',
        name: 'Tarjeta inconsistente',
        kind: 'credit_card',
        balance: 2_000_000,
        monthlyPayment: 0,
        annualRateEA: 0,
        paymentDay: 15,
        scheduleStartDateISO: '2026-01-01',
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
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    expect(plan.totalPrincipal).toBe(3_000_000)
    expect(plan.months).toBe(4)
    expect(plan.items[0]?.balance).toBe(3_000_000)
  })
  test('does not treat a one-off statement override as the recurring minimum', () => {
    const debts = [
      debt({
        id: 'card',
        name: 'Tarjeta Nu',
        kind: 'credit_card',
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        scheduleStartDateISO: '2026-01-01',
        paymentStrategy: 'minimum_estimated',
        currentStatementOverride: { amount: 0, dueDateISO: '2026-01-15' },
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
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    // The override zeroes only the January cycle; February bills the plan
    // quota again. The zero cycle still consumes January, so the four
    // quotas land in Feb–May — neither stuck nor settled in 2 months.
    expect(plan.monthlyCommitted).toBe(775_000)
    expect(plan.months).toBe(5)
    expect(plan.stuckDebtIds).toEqual([])
  })

  test('avalanche targets the highest effective rate, not the nominal EA', () => {
    const debts = [
      debt({
        id: 'card',
        name: 'Tarjeta sin interés',
        kind: 'credit_card',
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        scheduleStartDateISO: '2026-01-01',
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
      debt({
        id: 'loan',
        name: 'Préstamo',
        kind: 'loan',
        balance: 1_000_000,
        monthlyPayment: 100_000,
        annualRateEA: 0.24,
      }),
    ]
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 200_000,
      todayISO: '2026-01-01',
    })
    // The card's nominal EA is higher, but its plan charges 0% — avalanche
    // must target the loan that actually accrues interest.
    expect(plan.targetDebtId).toBe('loan')
    expect(plan.items.map((item) => item.debtId)).toEqual(['loan', 'card'])
  })
  test('does not claim interest savings against a stuck baseline', () => {
    const debts = [
      debt({
        id: 'a',
        name: 'Crédito',
        balance: 1_000_000,
        monthlyPayment: 10_000,
        annualRateEA: 0.3,
      }),
    ]
    // The 10K minimum does not cover the ~22K monthly interest: the baseline
    // never pays off. With 300K extra it does — but comparing interest
    // against 600 months of compounding baseline interest is meaningless.
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 300_000,
      todayISO: '2026-01-01',
    })
    expect(plan.baselineInterest).toBeGreaterThan(0)
    expect(plan.months).not.toBeNull()
    expect(plan.monthsSaved).toBeNull()
    expect(plan.interestSaved).toBe(0)
  })
  test('uses the scheduled quota and implied rate for a plans-only interest-free card', () => {
    const debts = [
      debt({
        id: 'card',
        name: 'Tarjeta Nu',
        kind: 'credit_card',
        balance: 3_100_000,
        monthlyPayment: 0,
        annualRateEA: 0.28,
        paymentDay: 15,
        scheduleStartDateISO: '2026-01-01',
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
    const plan = buildDebtPlan(debts, {
      strategy: 'avalanche',
      extraMonthly: 0,
      todayISO: '2026-01-01',
    })
    // monthlyPayment is 0 on the record, but the plan quotas are real: the
    // debt is neither stuck nor charged card-rate interest.
    expect(plan.monthlyCommitted).toBe(775_000)
    expect(plan.months).toBe(4)
    expect(plan.totalInterest).toBe(0)
    expect(plan.stuckDebtIds).toEqual([])
    expect(plan.items[0]).toMatchObject({ monthlyPayment: 775_000, months: 4, stuck: false })
  })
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
