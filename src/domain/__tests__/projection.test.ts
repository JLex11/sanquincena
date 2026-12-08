import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { pocketBalance } from '../pockets'
import { projectCashFlow } from '../projection'
import { setReceivableCollected } from '../receivable'
import type { FinancialState } from '../types'

function makeBaseState(startDateISO = '2026-01-01'): FinancialState {
  const state = createEmptyFinancialState(startDateISO)
  state.initialized = true
  return state
}

/** Rebuilds the default pockets with the balances a fixture needs. */
function setPockets(
  state: FinancialState,
  operatingBalance: number,
  remuneratedBalance: number,
  remuneratedRateEA = 0,
): void {
  state.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: operatingBalance,
      rateEA: 0,
      system: true,
      createdAtISO: state.anchorDateISO,
    },
    {
      id: 'remunerated',
      name: 'Bolsillo remunerado',
      balance: remuneratedBalance,
      rateEA: remuneratedRateEA,
      createdAtISO: state.anchorDateISO,
    },
  ]
}

function pocket(state: FinancialState, id: string) {
  const found = state.pockets.find((item) => item.id === id)
  if (!found) throw new Error(`missing pocket ${id}`)
  return found
}

/** Copy of the state with one pocket balance replaced, without mutating the original. */
function withOperatingBalance(state: FinancialState, balance: number): FinancialState {
  return {
    ...state,
    pockets: state.pockets.map((item) => (item.id === 'operating' ? { ...item, balance } : item)),
  }
}

describe('projectCashFlow', () => {
  test('preserves scheduled dates for overdue events while applying them on the projection date', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 2000, 0)
    state.rules = [
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 100,
        frequency: 'once',
        startDateISO: '2026-02-10',
        pocketId: 'operating',
        category: 'Hogar',
        active: true,
      },
    ]
    state.exceptions['rent:2026-02-10'] = {
      key: 'rent:2026-02-10',
      ruleId: 'rent',
      originalDateISO: '2026-02-10',
      overrideDateISO: '2026-02-20',
    }
    state.debts = [
      {
        id: 'loan',
        name: 'Préstamo',
        kind: 'loan',
        balance: 1000,
        monthlyPayment: 200,
        annualRateEA: 0,
        cutoffDay: 1,
        paymentDay: 15,
        scheduleStartDateISO: '2026-02-01',
        extraPayments: [],
        active: true,
      },
    ]
    state.receivables = [
      {
        id: 'r',
        debtor: 'A',
        title: 'Cobro',
        amount: 300,
        expectedDateISO: '2026-02-17',
        includedInProjection: true,
        collected: false,
      },
    ]
    state.transfers = [
      { id: 't', from: 'operating', to: 'remunerated', amount: 50, dateISO: '2026-02-18' },
    ]

    const result = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 1 })
    const rule = result.timelineEvents.find((event) => event.source === 'rule')!
    expect(rule.originalDateISO).toBe('2026-02-10')
    expect(rule.scheduledDateISO).toBe('2026-02-20')
    expect(rule.dateISO).toBe('2026-03-01')
    for (const [source, scheduled] of [
      ['debt', '2026-02-15'],
      ['receivable', '2026-02-17'],
      ['transfer', '2026-02-18'],
    ] as const) {
      const event = result.timelineEvents.find((item) => item.source === source)!
      expect(event.scheduledDateISO).toBe(scheduled)
      expect(event.dateISO).toBe('2026-03-01')
    }
    expect(result.projectedEndTotal).toBe(2000)
    expect(result.timelineEvents.map((event) => event.source)).toEqual([
      'debt',
      'receivable',
      'transfer',
      'rule',
    ])
    expect(rule.balanceAfter).toBe(2000)

    state.exceptions['rent:2026-02-10']!.overrideDateISO = '2026-02-15'
    const tied = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 1 })
    expect(tied.timelineEvents.map((event) => event.source)).toEqual([
      'rule',
      'debt',
      'receivable',
      'transfer',
    ])
    expect(tied.timelineEvents[0]!.scheduledDateISO).toBe('2026-02-15')
    expect(tied.timelineEvents[0]!.balanceAfter).toBe(1900)
    expect(tied.timelineEvents[1]!.balanceAfter).toBe(1700)
  })
  test('includes overdue receivables once and keeps their event and balance consistent when collected', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 500, 0)
    state.receivables = [
      {
        id: 'included',
        debtor: 'Ana',
        title: 'Incluido',
        amount: 100,
        expectedDateISO: '2026-01-10',
        includedInProjection: true,
        collected: false,
      },
      {
        id: 'excluded',
        debtor: 'Luis',
        title: 'Excluido',
        amount: 200,
        expectedDateISO: '2026-01-11',
        includedInProjection: false,
        collected: false,
      },
    ]
    const options = { startDateISO: '2026-02-01', horizonDays: 2 }
    const before = projectCashFlow(state, options)
    expect(before.timelineEvents).toHaveLength(1)
    expect(before.timelineEvents[0]).toMatchObject({
      receivableId: 'included',
      scheduledDateISO: '2026-01-10',
      dateISO: '2026-02-01',
      amount: 100,
      balanceAfter: 600,
    })
    expect(before.points.map((point) => point.total)).toEqual([600, 600])
    expect(pocketBalance(state, 'operating')).toBe(500)

    const collected = setReceivableCollected(state, 'included', true, true)
    const after = projectCashFlow(collected, options)
    expect(pocketBalance(collected, 'operating')).toBe(600)
    expect(after.timelineEvents).toEqual([])
    expect(after.points.map((point) => point.total)).toEqual([600, 600])

    const reversed = setReceivableCollected(collected, 'included', false, true)
    expect(projectCashFlow(reversed, options).projectedEndTotal).toBe(600)
    expect(pocketBalance(reversed, 'operating')).toBe(500)

    const alreadyIncluded = withOperatingBalance(state, 600)
    const confirmed = setReceivableCollected(alreadyIncluded, 'included', true, false)
    expect(pocketBalance(confirmed, 'operating')).toBe(600)
    expect(projectCashFlow(confirmed, options).projectedEndTotal).toBe(600)
    expect(
      pocketBalance(setReceivableCollected(confirmed, 'included', false, true), 'operating'),
    ).toBe(600)
  })
  test('includes occurrences moved from distant months and keeps payment identity independent', () => {
    const state = makeBaseState('2026-01-01')
    state.rules = [
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 100,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
        pocketId: 'operating',
        category: 'Hogar',
        active: true,
      },
    ]
    state.exceptions['rent:2026-01-15'] = {
      key: 'rent:2026-01-15',
      ruleId: 'rent',
      originalDateISO: '2026-01-15',
      overrideDateISO: '2026-06-15',
    }
    state.paidOccurrenceKeys['rent:2026-06-15'] = true
    for (const month of ['02', '03', '04', '05'])
      state.paidOccurrenceKeys[`rent:2026-${month}-15`] = true

    const result = projectCashFlow(state, { startDateISO: '2026-06-01', horizonDays: 30 })
    const events = result.timelineEvents.filter(
      (event) =>
        event.ruleId === 'rent' && ['2026-01-15', '2026-06-15'].includes(event.originalDateISO),
    )
    expect(events).toHaveLength(2)
    expect(events.find((event) => event.originalDateISO === '2026-01-15')?.paid).toBe(false)
    expect(events.find((event) => event.originalDateISO === '2026-06-15')?.paid).toBe(true)
    expect(result.projectedEndTotal).toBe(-100)
  })
  test('generates daily points with daily compound yield only on positive remunerated pocket', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 2_000_000, 3_000_000, 0.11)

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(res.points).toHaveLength(365)
    expect(res.projectedTotalInterestEarned).toBe(330_000)
    expect(res.projectedEndTotal).toBe(5_330_000)

    for (const pt of res.points) {
      expect(pt.operatingBalance + pt.remuneratedBalance).toBe(pt.total)
    }
  })

  test('shows daily yield as nonzero visible changes without adding it twice', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 200, 1_000, 0.1)
    const result = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const yields = result.timelineEvents.filter((event) => event.source === 'yield')

    expect(yields.length).toBeGreaterThan(0)
    expect(
      yields.every(
        (event) => event.amount > 0 && event.kind === 'income' && event.pocketId === 'remunerated',
      ),
    ).toBe(true)
    expect(yields.reduce((sum, event) => sum + event.amount, 0)).toBe(100)
    expect(result.projectedEndTotal).toBe(1_300)
    expect(yields[yields.length - 1]?.balanceAfter).toBe(1_300)
    for (const event of yields) {
      expect(event.balanceAfter).toBe(
        result.points.find((point) => point.dateISO === event.dateISO)!.total,
      )
    }

    pocket(state, 'remunerated').rateEA = 0
    expect(
      projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 }).timelineEvents,
    ).toEqual([])
  })

  test('shows yield after same-day cash flows and reflects their resulting balance', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 100, 1_000_000, 0.1)
    state.rules = [
      {
        id: 'deposit',
        title: 'Ingreso',
        kind: 'income',
        amount: 1_000,
        frequency: 'once',
        startDateISO: '2026-01-01',
        pocketId: 'remunerated',
        category: '',
        active: true,
      },
    ]
    const result = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 1 })
    expect(result.timelineEvents.map((event) => event.source)).toEqual(['rule', 'yield'])
    const [deposit, interest] = result.timelineEvents
    expect(interest!.balanceAfter - deposit!.balanceAfter).toBe(interest!.amount)
    expect(interest!.balanceAfter).toBe(result.points[0]!.total)
  })

  test('reports unsafe future totals rather than returning rounded or infinite amounts', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 0, Number.MAX_SAFE_INTEGER, 0.1)
    const result = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(result.error).toBeDefined()
    expect(result.points).toEqual([])
    expect(result.timelineEvents).toEqual([])

    setPockets(state, Number.MAX_SAFE_INTEGER, 0)
    state.rules = [
      {
        id: 'income',
        title: 'Ingreso',
        kind: 'income',
        amount: 1,
        frequency: 'once',
        startDateISO: '2026-01-01',
        pocketId: 'operating',
        category: '',
        active: true,
      },
    ]
    expect(
      projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 1 }).error,
    ).toBeDefined()

    state.rules = []
    pocket(state, 'operating').balance = 0
    state.debts = [
      {
        id: 'large',
        name: 'Préstamo',
        kind: 'loan',
        balance: Number.MAX_SAFE_INTEGER,
        monthlyPayment: 1,
        annualRateEA: 1_000_000_000,
        cutoffDay: 1,
        paymentDay: 1,
        extraPayments: [],
        active: true,
      },
    ]
    expect(
      projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 1 }).error,
    ).toBeDefined()
  })

  test('expands once, monthly, semiannual, and monthly_buffer rules with leap clamping', () => {
    const state = makeBaseState('2028-01-01')
    state.rules = [
      {
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: '2028-01-01',
        dayOfMonth: 31,
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
      {
        id: 'prima',
        title: 'Prima',
        kind: 'income',
        amount: 500_000,
        frequency: 'semiannual',
        startDateISO: '2028-01-01',
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
        pocketId: 'operating',
        category: 'Prima',
        active: true,
      },
      {
        id: 'buf',
        title: 'Colchón',
        kind: 'expense',
        amount: 200_000,
        frequency: 'monthly_buffer',
        startDateISO: '2028-01-01',
        dayOfMonth: 20,
        pocketId: 'operating',
        category: 'Variables',
        active: true,
      },
      {
        id: 'once',
        title: 'Único',
        kind: 'expense',
        amount: 300_000,
        frequency: 'once',
        startDateISO: '2028-03-10',
        pocketId: 'operating',
        category: 'Otros',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2028-01-01', horizonDays: 366 })
    const salDates = res.timelineEvents.filter((e) => e.ruleId === 'sal').map((e) => e.dateISO)
    expect(salDates).toContain('2028-02-29')
    expect(salDates).toHaveLength(12)

    const primaDates = res.timelineEvents.filter((e) => e.ruleId === 'prima').map((e) => e.dateISO)
    expect(primaDates).toEqual(['2028-06-15', '2028-12-15'])

    expect(res.projectedEndTotal).toBe(12_000_000 + 1_000_000 - 2_400_000 - 300_000)
  })

  test('handles single-occurrence exceptions (skip, override amount/date across month boundary) and paid keys', () => {
    const state = makeBaseState('2026-04-01')
    setPockets(state, 5_000_000, 0)
    state.rules = [
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 25,
        pocketId: 'operating',
        category: 'Vivienda',
        active: true,
      },
    ]
    state.exceptions['rent:2026-04-25'] = {
      key: 'rent:2026-04-25',
      ruleId: 'rent',
      originalDateISO: '2026-04-25',
      overrideDateISO: '2026-05-02',
      overrideAmount: 1_200_000,
    }
    state.exceptions['rent:2026-05-25'] = {
      key: 'rent:2026-05-25',
      ruleId: 'rent',
      originalDateISO: '2026-05-25',
      skipped: true,
    }
    state.paidOccurrenceKeys['rent:2026-06-25'] = true

    const res = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 95 })
    const apr25 = res.points.find((p) => p.dateISO === '2026-04-25')!
    const may02 = res.points.find((p) => p.dateISO === '2026-05-02')!
    const may25 = res.points.find((p) => p.dateISO === '2026-05-25')!
    const jun25 = res.points.find((p) => p.dateISO === '2026-06-25')!

    expect(apr25.total).toBe(5_000_000)
    expect(may02.total).toBe(3_800_000)
    expect(may25.total).toBe(3_800_000)
    expect(jun25.total).toBe(3_800_000)
  })

  test('detects floor breaches and isolates What-if simulation from state', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 1_500_000, 0)
    state.liquidityFloor = 1_000_000
    state.rules = [
      {
        id: 'exp',
        title: 'Pago',
        kind: 'expense',
        amount: 800_000,
        frequency: 'once',
        startDateISO: '2026-01-10',
        pocketId: 'operating',
        category: 'General',
        active: true,
      },
    ]

    const base = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 30 })
    expect(base.floorBreaches.length).toBeGreaterThan(0)
    expect(base.floorBreaches[0]!.dateISO).toBe('2026-01-10')
    expect(base.lowestPoint?.total).toBe(700_000)

    const sim = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 30,
      simulation: {
        enabled: true,
        extraMonthlyIncome: 0,
        extraMonthlyExpense: 0,
        oneTimeDeltaToday: 500_000,
        extraDebtMonthlyPayment: 0,
      },
    })
    expect(sim.floorBreaches).toEqual([])
    expect(pocketBalance(state, 'operating')).toBe(1_500_000)
  })

  test('respects receivable inclusion/collection flags and stops debt installments at $0', () => {
    const state = makeBaseState('2026-01-01')
    setPockets(state, 2_000_000, 0)
    state.debts = [
      {
        id: 'd1',
        name: 'Préstamo',
        kind: 'loan',
        balance: 900_000,
        monthlyPayment: 500_000,
        annualRateEA: 0,
        cutoffDay: 1,
        paymentDay: 10,
        extraPayments: [],
        active: true,
      },
    ]
    state.receivables = [
      {
        id: 'rec-inc',
        debtor: 'Ana',
        title: 'Incluido',
        amount: 400_000,
        expectedDateISO: '2026-01-20',
        includedInProjection: true,
        collected: false,
      },
      {
        id: 'rec-exc',
        debtor: 'Luis',
        title: 'Excluido',
        amount: 1_000_000,
        expectedDateISO: '2026-01-21',
        includedInProjection: false,
        collected: false,
      },
      {
        id: 'rec-col',
        debtor: 'Sofía',
        title: 'Cobrado',
        amount: 1_000_000,
        expectedDateISO: '2026-01-22',
        includedInProjection: true,
        collected: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 120 })
    expect(res.timelineEvents.filter((e) => e.debtId === 'd1')).toHaveLength(2)
    expect(res.projectedEndTotal).toBe(2_000_000 - 900_000 + 400_000)
  })

  test('expands a semimonthly income rule into two payments per month without duplicates', () => {
    const state = makeBaseState('2026-01-01')
    state.rules = [
      {
        id: 'salary',
        title: 'Salario quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-01',
        semimonthlyDays: [15, 30],
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 31 })
    const events = res.timelineEvents.filter((event) => event.ruleId === 'salary')

    expect(events.map((event) => event.dateISO)).toEqual(['2026-01-15', '2026-01-30'])
    expect(events.map((event) => event.originalDateISO)).toEqual(['2026-01-15', '2026-01-30'])
    expect(events.map((event) => event.amount)).toEqual([2_000_000, 2_000_000])
    expect(events.every((event) => event.kind === 'income')).toBe(true)
    expect(new Set(events.map((event) => event.key)).size).toBe(2)

    expect(res.points.find((point) => point.dateISO === '2026-01-14')?.total).toBe(0)
    expect(res.points.find((point) => point.dateISO === '2026-01-15')?.total).toBe(2_000_000)
    expect(res.points.find((point) => point.dateISO === '2026-01-29')?.total).toBe(2_000_000)
    expect(res.points.find((point) => point.dateISO === '2026-01-30')?.total).toBe(4_000_000)
    expect(res.projectedEndTotal).toBe(4_000_000)
  })

  test('clamps a semimonthly day beyond month length to the last day (February 2026)', () => {
    const state = makeBaseState('2026-02-01')
    state.rules = [
      {
        id: 'semi-clamp',
        title: 'Pago quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-02-01',
        semimonthlyDays: [15, 31],
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-02-01', horizonDays: 28 })
    const events = res.timelineEvents.filter((event) => event.ruleId === 'semi-clamp')

    expect(events).toHaveLength(2)
    expect(events.map((event) => event.dateISO)).toEqual(['2026-02-15', '2026-02-28'])
    expect(events.map((event) => event.amount)).toEqual([2_000_000, 2_000_000])
    expect(res.projectedEndTotal).toBe(4_000_000)
  })

  test('deduplicates semimonthly days that clamp to the same month date', () => {
    const state = makeBaseState('2026-02-01')
    state.rules = [
      {
        id: 'semi-dedupe',
        title: 'Pago duplicado',
        kind: 'expense',
        amount: 100_000,
        frequency: 'semimonthly',
        startDateISO: '2026-02-01',
        semimonthlyDays: [28, 31],
        pocketId: 'operating',
        category: 'General',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-02-01', horizonDays: 28 })
    const events = res.timelineEvents.filter((event) => event.ruleId === 'semi-dedupe')

    expect(events).toHaveLength(1)
    expect(events[0]!.dateISO).toBe('2026-02-28')
    expect(res.projectedEndTotal).toBe(-100_000)
  })

  test('semimonthly startDateISO suppresses the payment before it in the starting month', () => {
    const state = makeBaseState('2026-01-01')
    state.rules = [
      {
        id: 'semi-start',
        title: 'Salario quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-20',
        semimonthlyDays: [15, 30],
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 31 })
    const events = res.timelineEvents.filter((event) => event.ruleId === 'semi-start')

    expect(events.map((event) => event.dateISO)).toEqual(['2026-01-30'])
    expect(res.points.find((point) => point.dateISO === '2026-01-15')?.total).toBe(0)
    expect(res.projectedEndTotal).toBe(2_000_000)
  })

  test('semimonthly endDateISO cuts the payments scheduled after it', () => {
    const state = makeBaseState('2026-01-01')
    state.rules = [
      {
        id: 'semi-end',
        title: 'Contrato quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-01',
        endDateISO: '2026-02-15',
        semimonthlyDays: [15, 30],
        pocketId: 'operating',
        category: 'Ingresos',
        active: true,
      },
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    const events = res.timelineEvents.filter((event) => event.ruleId === 'semi-end')

    expect(events.map((event) => event.dateISO)).toEqual(['2026-01-15', '2026-01-30', '2026-02-15'])
    expect(res.projectedEndTotal).toBe(6_000_000)
  })
})
