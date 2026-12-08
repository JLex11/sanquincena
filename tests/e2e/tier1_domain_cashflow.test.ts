import { describe, expect, test } from 'bun:test'
import { exportBackupJson, importBackupJson } from '../../src/domain/backup'
import { pocketBalance } from '../../src/domain/pockets'
import { projectCashFlow } from '../../src/domain/projection'
import { eaToDailyRate, eaToMonthlyRate } from '../../src/domain/rates'
import { reconcileRealBalanceToday } from '../../src/domain/reconciliation'
import {
  createTestStore,
  expectClose,
  expectPointAtDate,
  expectValidProjection,
  FIXED_TODAY_ISO,
  makeDebt,
  makeEmptyState,
  makeReceivable,
  makeRule,
  makeSimulation,
  makeTransfer,
  pocketOf,
  setPocketBalances,
  setPocketRate,
} from './helpers'

describe('Tier 1 — Cashflow Projection, Pockets, Rules, Reconciliation & Floor/What-if (F4, F5, F6, F9, F10)', () => {
  // ---------------------------------------------------------------------------
  // F4: 12-Month Daily Cash-Flow Projection Engine
  // ---------------------------------------------------------------------------
  test('F4-T1-01: projectCashFlow(365) produces contiguous daily points starting at startDateISO', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000 })

    const result = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expectValidProjection(result, 365)
    expect(result.points.length).toBeLessThanOrEqual(366)
    expect(result.points[0]!.dateISO).toBe('2026-01-01')
    expect(result.points[0]!.total).toBe(1_000_000)
  })

  test('F4-T1-02: 90-day and 365-day projections match identically over the first 90-day prefix', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_500_000, remunerated: 1_500_000 })
    setPocketRate(state, 'remunerated', 0.11)
    state.liquidityFloor = 1_000_000
    state.rules = [
      makeRule({
        id: 'r-inc',
        title: 'Salario',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'r-exp',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 5,
      }),
    ]

    const res90 = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    const res365 = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })

    expect(res90.points.length).toBeGreaterThanOrEqual(90)
    for (let i = 0; i < res90.points.length; i++) {
      expect(res365.points[i]!.dateISO).toBe(res90.points[i]!.dateISO)
      expect(res365.points[i]!.total).toBe(res90.points[i]!.total)
      expect(res365.points[i]!.belowFloor).toBe(res90.points[i]!.belowFloor)
    }
  })

  test('F4-T1-03: combined income, expense, debt installment, and receivable yield exact net trajectory', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_000_000, remunerated: 0 })
    setPocketRate(state, 'remunerated', 0)
    state.rules = [
      makeRule({
        id: 'r-sal',
        title: 'Salario',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'r-rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 1,
      }),
    ]
    state.debts = [
      makeDebt({
        id: 'd-0',
        name: 'Préstamo sin interés',
        balance: 5_000_000,
        monthlyPayment: 500_000,
        annualRateEA: 0,
        paymentDay: 10,
      }),
    ]
    state.receivables = [
      makeReceivable({
        id: 'rec-1',
        debtor: 'Juan',
        title: 'Reembolso',
        amount: 800_000,
        expectedDateISO: '2026-02-20',
      }),
    ]

    // 90 days from 2026-01-01 covers Jan, Feb, Mar (until 2026-03-31)
    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    expectValidProjection(res, 90)
    // 3 months: +3*3_000_000 - 3*1_500_000 - 3*500_000 + 800_000 = +3_800_000 net + 2_000_000 start = 5_800_000
    const endMar = expectPointAtDate(res, '2026-03-31')
    expect(endMar.total).toBe(5_800_000)
  })

  test('F4-T1-04: projectCashFlow is pure, deterministic, and never mutates input FinancialState', () => {
    const state = makeEmptyState(FIXED_TODAY_ISO)
    state.initialized = true
    setPocketBalances(state, { operating: 1_500_000, remunerated: 2_000_000 })
    setPocketRate(state, 'remunerated', 0.1)
    state.rules = [
      makeRule({
        id: 'r-1',
        title: 'Ingreso',
        kind: 'income',
        amount: 2_200_000,
        frequency: 'monthly',
        startDateISO: FIXED_TODAY_ISO,
        dayOfMonth: 15,
      }),
    ]
    const snapshotBefore = JSON.stringify(state)

    const run1 = projectCashFlow(state, { startDateISO: FIXED_TODAY_ISO, horizonDays: 365 })
    const run2 = projectCashFlow(state, { startDateISO: FIXED_TODAY_ISO, horizonDays: 365 })

    expect(JSON.stringify(state)).toBe(snapshotBefore)
    expect(run1).toEqual(run2)
  })

  test('F4-T1-05: lowestPoint, projectedEndTotal, and timelineEvents satisfy projection metadata invariants', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_000_000 })
    state.rules = [
      makeRule({
        id: 'r-out',
        title: 'Pago fuerte',
        kind: 'expense',
        amount: 1_600_000,
        frequency: 'once',
        startDateISO: '2026-01-10',
      }),
      makeRule({
        id: 'r-in',
        title: 'Pago proyecto',
        kind: 'income',
        amount: 2_500_000,
        frequency: 'once',
        startDateISO: '2026-01-20',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 30 })
    const minTotal = Math.min(...res.points.map((p) => p.total))
    expect(res.lowestPoint).not.toBeNull()
    expect(res.lowestPoint!.total).toBe(minTotal)
    expect(res.lowestPoint!.total).toBe(400_000)
    expect(res.lowestPoint!.dateISO).toBe('2026-01-10')
    expect(res.projectedEndTotal).toBe(res.points[res.points.length - 1]!.total)
    expect(res.projectedEndTotal).toBe(2_900_000)
    expect(res.timelineEvents.length).toBeGreaterThanOrEqual(2)
  })

  // ---------------------------------------------------------------------------
  // F5: 2-Pocket Liquidity & Daily Compound Yield
  // ---------------------------------------------------------------------------
  test('F5-T1-01: eaToDailyRate and eaToMonthlyRate match exact compound E.A. conversion formulas', () => {
    const rd = eaToDailyRate(0.11)
    const rm = eaToMonthlyRate(0.12)
    expectClose(rd, 1.11 ** (1 / 365) - 1, 1e-12)
    expectClose(rm, 1.12 ** (1 / 12) - 1, 1e-12)
    expectClose((1 + rd) ** 365 - 1, 0.11, 1e-9)
    expectClose((1 + rm) ** 12 - 1, 0.12, 1e-9)
  })

  test('F5-T1-02: Cuenta operativa earns 0% yield even when remuneratedRateEA > 0', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 10_000_000, remunerated: 0 })
    setPocketRate(state, 'remunerated', 0.12)

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(res.projectedTotalInterestEarned).toBe(0)
    expect(res.projectedEndTotal).toBe(10_000_000)
  })

  test('F5-T1-03: Bolsillo remunerado compounds daily over 365 days at configured E.A. rate', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 0, remunerated: 10_000_000 })
    setPocketRate(state, 'remunerated', 0.11)

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    // 10_000_000 * 0.11 = 1_100_000 after 365 compounded days (364 or 365 daily ticks depending on day-0 vs day-1 start)
    expect(res.projectedTotalInterestEarned).toBeGreaterThan(1_090_000)
    expectClose(res.projectedTotalInterestEarned, 1_100_000, 4_000)
    expectClose(res.projectedEndTotal, 10_000_000 + res.projectedTotalInterestEarned, 50)
  })

  test('F5-T1-04: PocketTransfer operating -> remunerated preserves day-of-transfer total and starts compounding', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 5_000_000, remunerated: 0 })
    setPocketRate(state, 'remunerated', 0.11)
    state.transfers = [
      makeTransfer({
        id: 'tx-in',
        from: 'operating',
        to: 'remunerated',
        amount: 2_000_000,
        dateISO: '2026-01-06',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const beforeTx = expectPointAtDate(res, '2026-01-05') as unknown as Record<string, number>
    const onTx = expectPointAtDate(res, '2026-01-06') as unknown as Record<string, number>

    expect(beforeTx.total).toBe(5_000_000)
    const opOnTx = onTx.operatingBalance ?? onTx.operating
    const remOnTx = onTx.remuneratedBalance ?? onTx.remunerated
    expect(opOnTx).toBe(3_000_000)
    expect(remOnTx).toBeGreaterThanOrEqual(2_000_000)
    expect(res.projectedTotalInterestEarned).toBeGreaterThan(200_000)
  })

  test('F5-T1-05: PocketTransfer remunerated -> operating lowers cumulative 12M compound yield', () => {
    const baseState = makeEmptyState('2026-01-01')
    baseState.initialized = true
    setPocketBalances(baseState, { operating: 1_000_000, remunerated: 5_000_000 })
    setPocketRate(baseState, 'remunerated', 0.12)

    const withWithdrawal = makeEmptyState('2026-01-01')
    withWithdrawal.initialized = true
    withWithdrawal.pockets = baseState.pockets.map((pocket) => ({ ...pocket }))
    withWithdrawal.transfers = [
      makeTransfer({
        id: 'tx-out',
        from: 'remunerated',
        to: 'operating',
        amount: 3_000_000,
        dateISO: '2026-01-15',
      }),
    ]

    const resStay = projectCashFlow(baseState, { startDateISO: '2026-01-01', horizonDays: 365 })
    const resWithdraw = projectCashFlow(withWithdrawal, {
      startDateISO: '2026-01-01',
      horizonDays: 365,
    })

    const onTx = expectPointAtDate(resWithdraw, '2026-01-15') as unknown as Record<string, number>
    const opOnTx = onTx.operatingBalance ?? onTx.operating
    expect(opOnTx).toBe(4_000_000)
    expect(resWithdraw.projectedTotalInterestEarned).toBeLessThan(
      resStay.projectedTotalInterestEarned,
    )
  })

  // ---------------------------------------------------------------------------
  // F6: Income & Expense Rules (once, monthly, semiannual, monthly_buffer)
  // ---------------------------------------------------------------------------
  test('F6-T1-01: once rule emits exactly one event on its date and never repeats', () => {
    const state = makeEmptyState('2026-03-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000 })
    state.rules = [
      makeRule({
        id: 'r-once',
        title: 'Bono único',
        kind: 'income',
        amount: 750_000,
        frequency: 'once',
        startDateISO: '2026-04-10',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 180 })
    expect(expectPointAtDate(res, '2026-04-09').total).toBe(1_000_000)
    expect(expectPointAtDate(res, '2026-04-10').total).toBe(1_750_000)
    expect(res.projectedEndTotal).toBe(1_750_000)
  })

  test('F6-T1-02: monthly rule expands across all 12 months in a 365-day projection', () => {
    const state = makeEmptyState('2026-03-01')
    state.initialized = true
    setPocketBalances(state, { operating: 0 })
    state.rules = [
      makeRule({
        id: 'r-m',
        title: 'Salario',
        kind: 'income',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: '2026-03-01',
        dayOfMonth: 15,
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 365 })
    expect(res.projectedEndTotal).toBe(12_000_000)
  })

  test('F6-T1-03: semiannual rule (Prima Jun & Dec) emits only in configured semiannualMonths', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 0 })
    state.rules = [
      makeRule({
        id: 'r-prima',
        title: 'Prima legal',
        kind: 'income',
        amount: 2_500_000,
        frequency: 'semiannual',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(expectPointAtDate(res, '2026-05-31').total).toBe(0)
    expect(expectPointAtDate(res, '2026-06-15').total).toBe(2_500_000)
    expect(expectPointAtDate(res, '2026-11-30').total).toBe(2_500_000)
    expect(expectPointAtDate(res, '2026-12-15').total).toBe(5_000_000)
    expect(res.projectedEndTotal).toBe(5_000_000)
  })

  test('F6-T1-04: monthly_buffer (colchón mensual) recurs monthly and deducts from operating pocket', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 3_000_000 })
    state.rules = [
      makeRule({
        id: 'r-buf',
        title: 'Colchón variables',
        kind: 'expense',
        amount: 600_000,
        frequency: 'monthly_buffer',
        startDateISO: '2026-01-01',
        dayOfMonth: 20,
        pocketId: 'operating',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    expect(expectPointAtDate(res, '2026-01-20').total).toBe(2_400_000)
    expect(expectPointAtDate(res, '2026-02-20').total).toBe(1_800_000)
    expect(expectPointAtDate(res, '2026-03-20').total).toBe(1_200_000)
  })

  test('F6-T1-05: inactive rule emits 0 events and endDateISO stops future recurrences', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 0 })
    state.rules = [
      makeRule({
        id: 'r-inactive',
        title: 'Inactivo',
        kind: 'income',
        amount: 5_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 5,
        active: false,
      }),
      makeRule({
        id: 'r-bounded',
        title: 'Contrato Q1',
        kind: 'income',
        amount: 1_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        endDateISO: '2026-03-31',
        dayOfMonth: 10,
        active: true,
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(expectPointAtDate(res, '2026-03-10').total).toBe(3_000_000)
    expect(res.projectedEndTotal).toBe(3_000_000)
  })

  test('F6-T1-06: weekly rule repeats every 7 days from its start date', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000 })
    state.rules = [
      makeRule({
        id: 'r-weekly',
        title: 'Mercado semanal',
        kind: 'expense',
        amount: 10_000,
        frequency: 'weekly',
        startDateISO: '2026-01-05',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 28 })
    const weekly = res.timelineEvents.filter((event) => event.source === 'rule')
    expect(weekly.map((event) => event.dateISO)).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
    ])
    expect(expectPointAtDate(res, '2026-01-28').total).toBe(960_000)
  })

  test('F6-T1-07: biweekly rule repeats every 14 days from its start date', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000 })
    state.rules = [
      makeRule({
        id: 'r-biweekly',
        title: 'Pago quincenal',
        kind: 'expense',
        amount: 10_000,
        frequency: 'biweekly',
        startDateISO: '2026-01-05',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 60 })
    const biweekly = res.timelineEvents.filter((event) => event.source === 'rule')
    expect(biweekly.map((event) => event.dateISO)).toEqual([
      '2026-01-05',
      '2026-01-19',
      '2026-02-02',
      '2026-02-16',
    ])
    expect(expectPointAtDate(res, '2026-02-28').total).toBe(960_000)
  })

  test('F6-T1-08: semimonthly rule emits two payments per month and clamps in February', () => {
    const januaryState = makeEmptyState('2026-01-01')
    januaryState.initialized = true
    setPocketBalances(januaryState, { operating: 0 })
    januaryState.rules = [
      makeRule({
        id: 'r-semi',
        title: 'Salario quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-01',
        semimonthlyDays: [15, 30],
      }),
    ]

    const january = projectCashFlow(januaryState, { startDateISO: '2026-01-01', horizonDays: 31 })
    const januaryEvents = january.timelineEvents.filter((event) => event.ruleId === 'r-semi')
    expect(januaryEvents.map((event) => event.dateISO)).toEqual(['2026-01-15', '2026-01-30'])
    expect(januaryEvents.map((event) => event.amount)).toEqual([2_000_000, 2_000_000])
    expect(new Set(januaryEvents.map((event) => event.key)).size).toBe(2)
    expect(expectPointAtDate(january, '2026-01-15').total).toBe(2_000_000)
    expect(january.projectedEndTotal).toBe(4_000_000)

    const februaryState = makeEmptyState('2026-02-01')
    februaryState.initialized = true
    setPocketBalances(februaryState, { operating: 0 })
    februaryState.rules = [
      makeRule({
        id: 'r-semi',
        title: 'Salario quincenal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-01',
        semimonthlyDays: [15, 30],
      }),
    ]

    const february = projectCashFlow(februaryState, { startDateISO: '2026-02-01', horizonDays: 28 })
    const februaryEvents = february.timelineEvents.filter((event) => event.ruleId === 'r-semi')
    expect(februaryEvents.map((event) => event.dateISO)).toEqual(['2026-02-15', '2026-02-28'])
    expect(february.projectedEndTotal).toBe(4_000_000)
  })

  test('F6-T1-09: semimonthly rule with semimonthlyDays survives an export/import round-trip', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    state.rules = [
      makeRule({
        id: 'r-semi-backup',
        title: 'Pago quincenal',
        kind: 'expense',
        amount: 450_000,
        frequency: 'semimonthly',
        startDateISO: '2026-01-01',
        semimonthlyDays: [10, 25],
      }),
    ]

    const imported = importBackupJson(exportBackupJson(state))
    expect(imported.ok).toBe(true)
    if (!imported.ok) return

    expect(imported.state.rules).toHaveLength(1)
    const importedRule = imported.state.rules[0]!
    expect(importedRule.frequency).toBe('semimonthly')
    expect(importedRule.semimonthlyDays).toEqual([10, 25])

    const res = projectCashFlow(imported.state, { startDateISO: '2026-01-01', horizonDays: 31 })
    expect(res.timelineEvents.map((event) => event.dateISO)).toEqual(['2026-01-10', '2026-01-25'])
    expect(res.projectedEndTotal).toBe(-900_000)
  })

  // ---------------------------------------------------------------------------
  // F9: "Ajustar saldo real hoy" Reconciliation
  // ---------------------------------------------------------------------------
  test('F9-T1-01: reconcileRealBalanceToday updates the operating pocket, anchorDateISO & lastReconciledAt', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalances(state, { operating: 800_000, remunerated: 2_000_000 })
    setPocketRate(state, 'remunerated', 0.1)
    state.rules = [
      makeRule({
        id: 'r1',
        title: 'Salario',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'monthly',
      }),
    ]

    const updated = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 1_950_000 } },
      '2026-03-15',
    )
    expect(pocketBalance(updated, 'operating')).toBe(1_950_000)
    expect(pocketBalance(updated, 'remunerated')).toBe(2_000_000)
    expect(updated.anchorDateISO).toBe('2026-03-15')
    expect(updated.lastReconciledAt).toBeDefined()
    expect(updated.rules).toEqual(state.rules)
  })

  test('F9-T1-02: reconcileRealBalanceToday updates the remunerated pocket without altering operating or E.A.', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalances(state, { operating: 1_200_000, remunerated: 500_000 })
    setPocketRate(state, 'remunerated', 0.11)

    const updated = reconcileRealBalanceToday(
      state,
      { pocketBalances: { remunerated: 2_750_000 } },
      '2026-03-15',
    )
    expect(pocketBalance(updated, 'operating')).toBe(1_200_000)
    expect(pocketBalance(updated, 'remunerated')).toBe(2_750_000)
    expect(pocketOf(updated, 'remunerated').rateEA).toBe(0.11)
  })

  test('F9-T1-03: reconcileRealBalanceToday via totalBalance computes operating = total - other pockets', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalances(state, { operating: 500_000, remunerated: 3_000_000 })
    setPocketRate(state, 'remunerated', 0.1)

    const updated = reconcileRealBalanceToday(state, { totalBalance: 5_000_000 }, '2026-03-15')
    expect(pocketBalance(updated, 'operating')).toBe(2_000_000)
    expect(pocketBalance(updated, 'remunerated')).toBe(3_000_000)
  })

  test('F9-T1-04: reconciling today shifts entire future projection curve by exact delta while keeping future items', () => {
    const state = makeEmptyState('2026-03-15')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000, remunerated: 0 })
    setPocketRate(state, 'remunerated', 0)
    state.rules = [
      makeRule({
        id: 'r-rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 800_000,
        frequency: 'monthly',
        startDateISO: '2026-03-15',
        dayOfMonth: 25,
      }),
    ]

    const beforeProj = projectCashFlow(state, { startDateISO: '2026-03-15', horizonDays: 60 })
    const reconciled = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 1_700_000 } },
      '2026-03-15',
    )
    const afterProj = projectCashFlow(reconciled, { startDateISO: '2026-03-15', horizonDays: 60 })

    expect(afterProj.projectedEndTotal - beforeProj.projectedEndTotal).toBe(700_000)
  })

  test('F9-T1-05: reconcileRealBalanceToday does not mutate input state reference', () => {
    const state = makeEmptyState('2026-03-15')
    setPocketBalances(state, { operating: 400_000 })
    const beforeSnap = JSON.stringify(state)

    const updated = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 900_000 } },
      '2026-03-15',
    )
    expect(updated).not.toBe(state)
    expect(JSON.stringify(state)).toBe(beforeSnap)
    expect(pocketBalance(state, 'operating')).toBe(400_000)
  })

  // ---------------------------------------------------------------------------
  // F10: Liquidity Floor Alerts & What-if Isolation
  // ---------------------------------------------------------------------------
  test('F10-T1-01: detects liquidity floor breach with earliest breach date and exact deficit', () => {
    const state = makeEmptyState('2026-04-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_500_000 })
    state.liquidityFloor = 1_000_000
    state.rules = [
      makeRule({
        id: 'r-drop',
        title: 'Pago tarjeta',
        kind: 'expense',
        amount: 900_000,
        frequency: 'once',
        startDateISO: '2026-04-05',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 30 })
    expect(res.floorBreaches.length).toBeGreaterThanOrEqual(1)
    expect(res.floorBreaches[0]!.dateISO).toBe('2026-04-05')
    expect(expectPointAtDate(res, '2026-04-05').belowFloor).toBe(true)
    expect(expectPointAtDate(res, '2026-04-05').total).toBe(600_000)
    expect(res.lowestPoint!.total).toBe(600_000)
  })

  test('F10-T1-02: healthy curve staying >= liquidityFloor emits zero floorBreaches', () => {
    const state = makeEmptyState('2026-04-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_000_000 })
    state.liquidityFloor = 1_000_000
    state.rules = [
      makeRule({
        id: 'r-ok',
        title: 'Mercado',
        kind: 'expense',
        amount: 500_000,
        frequency: 'once',
        startDateISO: '2026-04-10',
      }),
    ]

    const res = projectCashFlow(state, { startDateISO: '2026-04-01', horizonDays: 30 })
    expect(res.floorBreaches).toEqual([])
    expect(res.points.every((p) => p.belowFloor === false)).toBe(true)
  })

  test('F10-T1-03: What-if extraMonthlyIncome, extraMonthlyExpense & oneTimeDeltaToday overlay without mutating state', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 1_000_000 })

    const base = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    const simOneTime = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 90,
      simulation: makeSimulation({ oneTimeDeltaToday: 500_000 }),
    })
    const simMonthly = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 90,
      simulation: makeSimulation({
        oneTimeDeltaToday: 500_000,
        extraMonthlyIncome: 1_000_000,
        extraMonthlyExpense: 250_000,
      }),
    })

    expect(base.projectedEndTotal).toBe(1_000_000)
    expect(simOneTime.points[0]!.total).toBe(1_500_000)
    expect(simMonthly.projectedEndTotal).toBeGreaterThan(simOneTime.projectedEndTotal)
    expect(pocketBalance(state, 'operating')).toBe(1_000_000)
  })

  test('F10-T1-04: What-if extraDebtMonthlyPayment & remuneratedRateOverrideEA accelerate payoff and boost yield', () => {
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_000_000, remunerated: 4_000_000 })
    setPocketRate(state, 'remunerated', 0.08)
    state.debts = [
      makeDebt({
        id: 'd-1',
        name: 'Préstamo',
        balance: 1_200_000,
        monthlyPayment: 200_000,
        annualRateEA: 0.24,
        paymentDay: 10,
      }),
    ]

    const base = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const sim = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 365,
      simulation: makeSimulation({
        remuneratedRateOverrideEA: 0.14,
        extraDebtMonthlyPayment: 500_000,
      }),
    })

    expect(sim.projectedTotalInterestEarned).toBeGreaterThan(base.projectedTotalInterestEarned)
    expect(sim.projectedEndTotal).toBeGreaterThan(base.projectedEndTotal)
  })

  test('F10-T1-05: What-if simulation stays completely isolated from SyncKeyValueStore & JSON backup', () => {
    const store = createTestStore()
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalances(state, { operating: 2_000_000 })
    const savedJson = exportBackupJson(state)
    store.set('sanquincena.state', savedJson)

    const simulation = makeSimulation({
      oneTimeDeltaToday: 9_999_999,
      extraMonthlyIncome: 5_000_000,
    })
    const sim = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90, simulation })
    expect(sim.points[0]!.total).toBe(11_999_999)

    const persistedRaw = store.getString('sanquincena.state')!
    expect(persistedRaw).not.toContain('9999999')
    expect(persistedRaw).not.toContain('extraMonthlyIncome')
    const reloaded = importBackupJson(persistedRaw)
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) {
      expect(pocketBalance(reloaded.state, 'operating')).toBe(2_000_000)
    }
  })
})
