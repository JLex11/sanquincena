import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule, simulateExtraDebtPayment } from '../../src/domain/amortization'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../../src/domain/backup'
import {
  applyCopTextEdit,
  formatCOP,
  formatSpanishDate,
  parseCopDigits,
} from '../../src/domain/format'
import { projectCashFlow } from '../../src/domain/projection'
import { reconcileRealBalanceToday } from '../../src/domain/reconciliation'
import type { AppPreferences, DailyProjectionPoint, FinancialState } from '../../src/domain/types'
import { createMemoryStore, type SyncKeyValueStore } from '../../src/storage/kv'
import * as repoModule from '../../src/storage/repository'
import {
  BANNED_PACKAGES,
  expectClose,
  expectPointAtDate,
  expectValidProjection,
  extractJsxObjectLiteralProps,
  LAYOUT_ALLOWED_KEYS,
  listTsFiles,
  makeDebt,
  makeEmptyState,
  makeReceivable,
  makeRule,
  makeSimulation,
  makeTransfer,
  readProjectFile,
  STYLE_ALLOWED_KEYS,
  scanImports,
  stripComments,
} from './helpers'

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------

function pointOperating(p: DailyProjectionPoint): number {
  const rec = p as unknown as Record<string, unknown>
  return (rec.operatingBalance ?? rec.operating) as number
}

function pointRemunerated(p: DailyProjectionPoint): number {
  const rec = p as unknown as Record<string, unknown>
  return (rec.remuneratedBalance ?? rec.remunerated) as number
}

function setPocketBalance(state: FinancialState, id: string, balance: number): void {
  state.pockets = state.pockets.map((p) => (p.id === id ? { ...p, balance } : p))
}

function setPocketRate(state: FinancialState, id: string, rateEA: number): void {
  state.pockets = state.pockets.map((p) => (p.id === id ? { ...p, rateEA } : p))
}

function pocketBalanceOf(state: FinancialState, id: string): number {
  return state.pockets.find((p) => p.id === id)?.balance ?? 0
}

function resolveRepositoryAdapter() {
  const mod = repoModule as Record<string, unknown>
  const loadState = (mod.loadFinancialState ?? mod.loadState) as
    | ((store: SyncKeyValueStore, fallbackTodayISO?: string) => FinancialState)
    | undefined
  const saveState = (mod.saveFinancialState ?? mod.saveState) as
    | ((store: SyncKeyValueStore, state: FinancialState) => void)
    | undefined
  const loadPrefs = (mod.loadPreferences ?? mod.loadAppPreferences) as
    | ((store: SyncKeyValueStore) => AppPreferences)
    | undefined
  const savePrefs = (mod.savePreferences ?? mod.saveAppPreferences) as
    | ((store: SyncKeyValueStore, prefs: AppPreferences) => void)
    | undefined

  if (typeof loadState !== 'function' || typeof saveState !== 'function') {
    throw new Error('src/storage/repository.ts missing loadFinancialState/saveFinancialState')
  }
  if (typeof loadPrefs !== 'function' || typeof savePrefs !== 'function') {
    throw new Error('src/storage/repository.ts missing loadPreferences/savePreferences')
  }
  return { loadState, saveState, loadPrefs, savePrefs }
}

function dumpMemoryStore(store: SyncKeyValueStore): Record<string, string> {
  const keys = [
    'sanquincena:financial_state',
    'sanquincena:preferences',
    'financial_state',
    'preferences',
    'state',
    'prefs',
  ]
  const out: Record<string, string> = {}
  for (const k of keys) {
    const v = store.getString(k)
    if (v !== undefined) out[k] = v
  }
  return out
}

// ===========================================================================
// Tier 3 — 20 Cross-Feature Pairwise Tests (T3-01 .. T3-20)
// ===========================================================================

describe('Tier 3 — Cross-Feature Pairwise Combinations (T3-01 .. T3-20)', () => {
  test('T3-01 (F7 x F10): Extra debt payment frees monthly cashflow and eliminates future liquidity floor breach', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_200_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.liquidityFloor = 1_000_000
    state.rules.push(
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'gastos',
        title: 'Gastos fijos',
        kind: 'expense',
        amount: 1_650_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 20,
      }),
    )
    const card = makeDebt({
      id: 'tc-1',
      name: 'Tarjeta Crédito',
      kind: 'credit_card',
      balance: 2_500_000,
      monthlyPayment: 700_000,
      annualRateEA: 0.24,
      cutoffDay: 25,
      paymentDay: 10,
    })
    state.debts.push(card)

    const before = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expectValidProjection(before, 365)
    expect(before.floorBreaches.length).toBeGreaterThan(0)
    expect(before.floorBreaches[0].dateISO).toBe('2026-03-10')
    expect(before.lowestPoint!.total).toBeLessThan(700_000)

    const sim = simulateExtraDebtPayment(card, 1_900_000, '2026-01-01')
    expect(sim.monthsSaved).toBeGreaterThanOrEqual(2)
    expect(sim.interestSaved).toBeGreaterThan(0)

    // Apply extra payment (external funds, deductFromOperating: false)
    card.balance = 600_000
    card.extraPayments.push({
      id: 'ep-1',
      dateISO: '2026-01-01',
      amount: 1_900_000,
      deductFromOperating: false,
    })

    const after = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(after.floorBreaches).toEqual([])
    expect(after.lowestPoint!.total).toBeGreaterThanOrEqual(1_500_000)
    const debtEventsAfter = after.timelineEvents.filter((e) => e.debtId === 'tc-1')
    expect(debtEventsAfter.length).toBe(1)
    expect(debtEventsAfter[0].dateISO).toBe('2026-01-10')
  })

  test('T3-02 (F9 x F5 x F16): Ajustar saldo real hoy + bolsillo remunerado daily compounding + pocket transfer', () => {
    let state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 500_000)
    setPocketBalance(state, 'remunerated', 2_000_000)
    setPocketRate(state, 'remunerated', 0.11)
    state.liquidityFloor = 500_000

    state = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 3_500_000 } },
      '2026-01-01',
    )
    expect(pocketBalanceOf(state, 'operating')).toBe(3_500_000)
    expect(pocketBalanceOf(state, 'remunerated')).toBe(2_000_000)
    expect(typeof state.lastReconciledAt).toBe('string')

    state.transfers.push(
      makeTransfer({
        id: 'tx-1',
        from: 'operating',
        to: 'remunerated',
        amount: 3_000_000,
        dateISO: '2026-01-16',
        note: 'Excedente quincena',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expectValidProjection(res, 365)

    const jan15 = expectPointAtDate(res, '2026-01-15')
    expect(pointOperating(jan15)).toBe(3_500_000)
    expectClose(pointRemunerated(jan15), 2_008_595, 500)

    const jan16 = expectPointAtDate(res, '2026-01-16')
    expect(pointOperating(jan16)).toBe(500_000)
    expectClose(pointRemunerated(jan16), 5_010_026, 600)

    expect(res.projectedTotalInterestEarned).toBeGreaterThan(500_000)
    expect(res.projectedTotalInterestEarned).toBeLessThan(550_000)
    for (const pt of res.points) {
      expect(pointOperating(pt) + pointRemunerated(pt)).toBe(pt.total)
    }
  })

  test('T3-03 (F6 x F14): Single-occurrence exception moving date across month boundary + Paid/Pending toggle', () => {
    const state = makeEmptyState('2026-04-15')
    setPocketBalance(state, 'operating', 3_000_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.rules.push(
      makeRule({
        id: 'r-rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 28,
        category: 'Vivienda',
      }),
    )
    state.exceptions['r-rent:2026-04-28'] = {
      key: 'r-rent:2026-04-28',
      ruleId: 'r-rent',
      originalDateISO: '2026-04-28',
      overrideAmount: 1_650_000,
      overrideDateISO: '2026-05-03',
    }

    const resUnpaid = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 90 })
    expect(expectPointAtDate(resUnpaid, '2026-04-28').total).toBe(3_000_000)
    const mayRent = resUnpaid.timelineEvents.filter(
      (e) => e.ruleId === 'r-rent' && e.dateISO.startsWith('2026-05'),
    )
    expect(mayRent.map((e) => e.dateISO)).toEqual(['2026-05-03', '2026-05-28'])
    expect(expectPointAtDate(resUnpaid, '2026-05-03').total).toBe(1_350_000)

    // Mark moved occurrence paid (keyed either by original or resolved date)
    state.paidOccurrenceKeys['r-rent:2026-04-28'] = true
    state.paidOccurrenceKeys['r-rent:2026-05-03'] = true
    const resPaid = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 90 })
    expect(expectPointAtDate(resPaid, '2026-05-03').total).toBe(3_000_000)
    const movedEv = resPaid.timelineEvents.find(
      (e) => e.ruleId === 'r-rent' && e.dateISO === '2026-05-03',
    )
    expect(movedEv?.paid).toBe(true)

    // Toggle back to unpaid
    state.paidOccurrenceKeys['r-rent:2026-04-28'] = false
    state.paidOccurrenceKeys['r-rent:2026-05-03'] = false
    const resRestored = projectCashFlow(state, { startDateISO: '2026-04-15', horizonDays: 90 })
    expect(expectPointAtDate(resRestored, '2026-05-03').total).toBe(1_350_000)
    const junRent = resRestored.timelineEvents.find(
      (e) => e.ruleId === 'r-rent' && e.dateISO === '2026-06-28',
    )
    expect(Math.abs(junRent!.amount)).toBe(1_500_000)
  })

  test('T3-04 (F8 x F10): Me deben include/exclude toggle flips liquidity floor breach alert status', () => {
    const state = makeEmptyState('2026-03-01')
    setPocketBalance(state, 'operating', 1_500_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.liquidityFloor = 1_000_000
    state.rules.push(
      makeRule({
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_200_000,
        frequency: 'monthly',
        startDateISO: '2026-03-01',
        dayOfMonth: 20,
      }),
    )
    const rec = makeReceivable({
      id: 'rec-1',
      debtor: 'Laura Gómez',
      title: 'Préstamo celular',
      amount: 900_000,
      expectedDateISO: '2026-03-15',
      includedInProjection: false,
      collected: false,
    })
    state.receivables.push(rec)

    const excluded = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    expect(excluded.floorBreaches.length).toBeGreaterThan(0)
    expect(excluded.floorBreaches[0].dateISO).toBe('2026-03-20')
    expect(excluded.lowestPoint!.total).toBe(300_000)

    rec.includedInProjection = true
    const included = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    expect(expectPointAtDate(included, '2026-03-15').total).toBe(2_400_000)
    expect(expectPointAtDate(included, '2026-03-20').total).toBe(1_200_000)
    expect(included.floorBreaches).toEqual([])

    rec.includedInProjection = false
    const excludedAgain = projectCashFlow(state, { startDateISO: '2026-03-01', horizonDays: 30 })
    expect(excludedAgain.floorBreaches.length).toBeGreaterThan(0)
    expect(state.receivables.length).toBe(1)
  })

  test('T3-05 (F10 x F11 x F9): Active What-if simulation while mutating/reconciling saved state never leaks into SyncKeyValueStore', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const kv = createMemoryStore()
    let state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_000_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.liquidityFloor = 1_000_000
    state.rules.push(
      makeRule({
        id: 'exp-10',
        title: 'Gasto',
        kind: 'expense',
        amount: 1_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 10,
      }),
    )
    saveState(kv, state)

    const simulation = makeSimulation({
      enabled: true,
      extraMonthlyIncome: 1_000_000,
      oneTimeDeltaToday: 500_000,
    })

    // Reconcile & add once expense while What-if simulation is active in memory
    state = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 2_800_000 } },
      '2026-01-01',
    )
    state.rules.push(
      makeRule({
        id: 'once-20',
        title: 'Compra puntual',
        kind: 'expense',
        amount: 400_000,
        frequency: 'once',
        startDateISO: '2026-01-20',
      }),
    )
    saveState(kv, state)

    const realProj = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 31 })
    const simProj = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 31,
      simulation,
    })

    expect(expectPointAtDate(realProj, '2026-01-01').total).toBe(2_800_000)
    expect(expectPointAtDate(realProj, '2026-01-20').total).toBe(900_000)
    expect(simProj.projectedEndTotal).toBeGreaterThan(realProj.projectedEndTotal)
    expect(expectPointAtDate(simProj, '2026-01-01').total).toBe(3_300_000)

    // Raw KV store must contain zero SimulationPatch fields
    const rawDump = JSON.stringify(dumpMemoryStore(kv))
    expect(rawDump).not.toContain('extraMonthlyIncome')
    expect(rawDump).not.toContain('oneTimeDeltaToday')

    // Cold rehydration returns saved base state without simulation
    const rehydrated = loadState(kv, '2026-01-01')
    expect(pocketBalanceOf(rehydrated, 'operating')).toBe(2_800_000)
    expect(rehydrated.rules.length).toBe(2)

    // Static check: FinancialStore.tsx must keep simulation out of repository/MMKV writes
    const storeSrc = stripComments(readProjectFile('src/state/FinancialStore.tsx'))
    expect(storeSrc).toContain('setSimulation')
    expect(storeSrc).toContain('resetSimulation')
  })

  test('T3-06 (F12 x F4-F8/F11/F14): Full JSON export -> total reset -> validated JSON import roundtrip', () => {
    const { saveState, loadState, savePrefs, loadPrefs } = resolveRepositoryAdapter()
    const kv = createMemoryStore()

    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    state.lastReconciledAt = '2026-01-01T10:00:00Z'
    setPocketBalance(state, 'operating', 1_850_000)
    setPocketBalance(state, 'remunerated', 4_200_000)
    setPocketRate(state, 'remunerated', 0.115)
    state.liquidityFloor = 1_200_000
    state.rules.push(
      makeRule({
        id: 'r1',
        title: 'Bono',
        kind: 'income',
        amount: 800_000,
        frequency: 'once',
        startDateISO: '2026-02-10',
      }),
      makeRule({
        id: 'r2',
        title: 'Salario',
        kind: 'income',
        amount: 3_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'r3',
        title: 'Prima',
        kind: 'income',
        amount: 1_750_000,
        frequency: 'semiannual',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
      }),
      makeRule({
        id: 'r4',
        title: 'Colchón',
        kind: 'expense',
        amount: 600_000,
        frequency: 'monthly_buffer',
        startDateISO: '2026-01-01',
        dayOfMonth: 25,
      }),
    )
    state.exceptions['r4:2026-02-25'] = {
      key: 'r4:2026-02-25',
      ruleId: 'r4',
      originalDateISO: '2026-02-25',
      skipped: true,
    }
    state.exceptions['r2:2026-03-15'] = {
      key: 'r2:2026-03-15',
      ruleId: 'r2',
      originalDateISO: '2026-03-15',
      overrideDateISO: '2026-03-16',
      overrideAmount: 3_700_000,
    }
    state.paidOccurrenceKeys['r2:2026-01-15'] = true
    state.transfers.push(
      makeTransfer({
        id: 't1',
        from: 'operating',
        to: 'remunerated',
        amount: 500_000,
        dateISO: '2026-01-20',
      }),
    )
    state.debts.push(
      makeDebt({
        id: 'd1',
        name: 'Préstamo',
        balance: 3_000_000,
        monthlyPayment: 400_000,
        annualRateEA: 0.19,
        extraPayments: [
          { id: 'ep1', dateISO: '2026-01-01', amount: 250_000, deductFromOperating: false },
        ],
      }),
    )
    state.receivables.push(
      makeReceivable({
        id: 'rec1',
        debtor: 'Socio',
        title: 'Reembolso',
        amount: 650_000,
        expectedDateISO: '2026-04-05',
      }),
    )
    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: false,
    }

    const baseProjection = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const backupStr = exportBackupJson(state, prefs)

    // Total reset
    kv.clearAll()
    const empty = createEmptyFinancialState('2026-01-01')
    saveState(kv, empty)
    expect(loadState(kv, '2026-01-01').initialized).toBe(false)
    expect(loadState(kv, '2026-01-01').rules).toEqual([])

    // Re-import
    const imported = importBackupJson(backupStr)
    expect(imported.ok).toBe(true)
    if (!imported.ok) throw new Error(imported.error)

    expect(imported.state).toEqual(state)
    expect(imported.preferences).toEqual(prefs)

    saveState(kv, imported.state)
    if (imported.preferences) savePrefs(kv, imported.preferences)
    expect(loadPrefs(kv)).toEqual(prefs)

    const restoredProjection = projectCashFlow(loadState(kv, '2026-01-01'), {
      startDateISO: '2026-01-01',
      horizonDays: 365,
    })
    expect(restoredProjection).toEqual(baseProjection)
  })

  test('T3-07 (F2 x F4 x F6): semiannual (Prima) + monthly_buffer + monthly Day-31 clamping across leap and non-leap years', () => {
    const makeRuleset = () => [
      makeRule({
        id: 'sal31',
        title: 'Salario fin de mes',
        kind: 'income',
        amount: 4_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 31,
      }),
      makeRule({
        id: 'prima',
        title: 'Prima legal',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'semiannual',
        startDateISO: '2026-01-01',
        dayOfMonth: 30,
        semiannualMonths: [6, 12],
      }),
      makeRule({
        id: 'colchon',
        title: 'Colchón variables',
        kind: 'expense',
        amount: 800_000,
        frequency: 'monthly_buffer',
        startDateISO: '2026-01-01',
        dayOfMonth: 25,
      }),
    ]

    const sA = makeEmptyState('2026-06-01')
    sA.rules = makeRuleset()
    const runA = projectCashFlow(sA, { startDateISO: '2026-06-01', horizonDays: 365 })
    expectValidProjection(runA, 365)

    const salDatesA = runA.timelineEvents.filter((e) => e.ruleId === 'sal31').map((e) => e.dateISO)
    expect(salDatesA).toContain('2026-06-30')
    expect(salDatesA).toContain('2026-09-30')
    expect(salDatesA).toContain('2026-11-30')
    expect(salDatesA).toContain('2027-02-28')
    expect(salDatesA).toContain('2027-04-30')
    expect(salDatesA.length).toBe(12)

    const primaDatesA = runA.timelineEvents
      .filter((e) => e.ruleId === 'prima')
      .map((e) => e.dateISO)
    expect(primaDatesA).toEqual(['2026-06-30', '2026-12-30'])

    const sB = makeEmptyState('2027-06-01')
    sB.rules = makeRuleset()
    const runB = projectCashFlow(sB, { startDateISO: '2027-06-01', horizonDays: 365 })
    expectValidProjection(runB, 365)

    const salDatesB = runB.timelineEvents.filter((e) => e.ruleId === 'sal31').map((e) => e.dateISO)
    expect(salDatesB).toContain('2028-02-29')
    expect(salDatesB).not.toContain('2028-02-28')
    expect(salDatesB).not.toContain('2028-03-03')
  })

  test('T3-08 (F7 x F5 x F14 x F15): Debt reaching $0 mid-year + transfer/yield interaction + timeline running balance consistency', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_500_000)
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRate(state, 'remunerated', 0.11)
    state.rules.push(
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 3_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
    )
    state.debts.push(
      makeDebt({
        id: 'tc',
        name: 'Tarjeta',
        kind: 'credit_card',
        balance: 1_300_000,
        monthlyPayment: 500_000,
        annualRateEA: 0.24,
        paymentDay: 10,
      }),
    )
    state.transfers.push(
      makeTransfer({
        id: 'tr-1',
        from: 'operating',
        to: 'remunerated',
        amount: 1_000_000,
        dateISO: '2026-04-20',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    const debtEvents = res.timelineEvents.filter((e) => e.debtId === 'tc')
    expect(debtEvents.map((e) => e.dateISO)).toEqual(['2026-01-10', '2026-02-10', '2026-03-10'])
    expect(Math.abs(debtEvents[2].amount)).toBeLessThan(500_000)

    const apr19 = expectPointAtDate(res, '2026-04-19')
    const apr20 = expectPointAtDate(res, '2026-04-20')
    expect(pointRemunerated(apr20) - pointRemunerated(apr19)).toBeGreaterThanOrEqual(1_000_000)

    // Running balance on last event of a day matches daily point total within yield rounding
    const mar15Events = res.timelineEvents.filter((e) => e.dateISO === '2026-03-15')
    if (mar15Events.length > 0) {
      const lastEv = mar15Events[mar15Events.length - 1] as unknown as Record<string, unknown>
      const bal = (lastEv.balanceAfter ?? lastEv.runningBalance) as number | undefined
      if (typeof bal === 'number') {
        expectClose(bal, expectPointAtDate(res, '2026-03-15').total, 500)
      }
    }
  })

  test('T3-09 (F12 x F11): Corrupt JSON import attempts leave existing persisted state byte-for-byte untouched', () => {
    const { saveState, savePrefs } = resolveRepositoryAdapter()
    const kv = createMemoryStore()
    const state = makeEmptyState('2026-01-01')
    state.initialized = true
    setPocketBalance(state, 'operating', 4_500_000)
    state.rules.push(
      makeRule({
        id: 'r1',
        title: 'Sueldo',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'monthly',
      }),
    )
    state.debts.push(
      makeDebt({
        id: 'd1',
        name: 'Crédito',
        balance: 1_000_000,
        monthlyPayment: 200_000,
        annualRateEA: 0.15,
      }),
    )
    saveState(kv, state)
    savePrefs(kv, { themeMode: 'dark', defaultHorizonDays: 365, quickAddOverlayEnabled: false })

    const snapshot = dumpMemoryStore(kv)
    const validRaw = JSON.parse(exportBackupJson(state)) as Record<string, unknown>
    const payloads = [
      '{ bad json',
      JSON.stringify({ ...validRaw, schemaVersion: 99 }),
      JSON.stringify({ schemaVersion: 1, rules: [] }),
      JSON.stringify({
        ...validRaw,
        state: {
          ...((validRaw.state ?? validRaw) as Record<string, unknown>),
          pockets: (
            (validRaw.state ?? validRaw) as { pockets: Array<Record<string, unknown>> }
          ).pockets.map((pocket) =>
            pocket.id === 'operating' ? { ...pocket, balance: 'abc' } : pocket,
          ),
        },
      }),
      JSON.stringify({
        ...validRaw,
        state: {
          ...((validRaw.state ?? validRaw) as Record<string, unknown>),
          anchorDateISO: '2026-02-30',
        },
      }),
    ]

    for (const payload of payloads) {
      const res = importBackupJson(payload)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.error.trim().length).toBeGreaterThan(0)
      }
      expect(dumpMemoryStore(kv)).toEqual(snapshot)
    }
  })

  test('T3-10 (F11 x F3): Theme and horizon preference persistence survives sample dataset overwrite', () => {
    const { saveState, loadState, savePrefs, loadPrefs } = resolveRepositoryAdapter()
    const kv = createMemoryStore()
    savePrefs(kv, {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: false,
    })

    const sample1 = createSampleFinancialState('2026-01-01')
    sample1.rules.push(
      makeRule({
        id: 'custom-rule',
        title: 'Mi Regla Custom',
        kind: 'expense',
        amount: 250_000,
        frequency: 'once',
      }),
    )
    saveState(kv, sample1)

    const sample2 = createSampleFinancialState('2026-01-01')
    saveState(kv, sample2)

    const reloadedState = loadState(kv, '2026-01-01')
    const reloadedPrefs = loadPrefs(kv)
    expect(reloadedState.initialized).toBe(true)
    expect(reloadedState.rules.some((r) => r.title === 'Mi Regla Custom')).toBe(false)
    expect(reloadedPrefs).toEqual({
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: false,
    })

    const proj = projectCashFlow(reloadedState, {
      startDateISO: '2026-01-01',
      horizonDays: reloadedPrefs.defaultHorizonDays,
    })
    expectValidProjection(proj, 90)
  })

  test('T3-11 (F2 x F6 x F7): MoneyInput (applyCopTextEdit/parseCopDigits) feeds Rule & Debt creation with exact integers', () => {
    let text = ''
    for (const next of ['1', '12', '125', '1250', '1250000']) {
      text = applyCopTextEdit(text, next)
    }
    expect(text).toBe('1.250.000')

    // Backspace deleting first dot in '1.250.000' -> proposed '1250.000' drops '1' -> '250.000'
    expect(applyCopTextEdit('1.250.000', '1250.000')).toBe('250.000')
    expect(applyCopTextEdit('', '$ 2.450.000 COP')).toBe('2.450.000')
    expect(applyCopTextEdit('', 'ab12cd')).toBe('12')

    const rule = makeRule({
      id: 'parsed-rule',
      title: 'Arriendo',
      kind: 'expense',
      amount: parseCopDigits('1.250.000'),
      frequency: 'monthly',
    })
    const debt = makeDebt({
      id: 'parsed-debt',
      name: 'Tarjeta',
      balance: parseCopDigits(applyCopTextEdit('', '$ 2.450.000 COP')),
      monthlyPayment: 400_000,
      annualRateEA: 0.24,
    })

    expect(rule.amount).toBe(1_250_000)
    expect(debt.balance).toBe(2_450_000)
    expect(formatCOP(-0)).toBe('$0')
    expect(formatCOP(Number.NaN)).toBe('$0')
    expect(formatCOP(1_250_000, { signed: true })).toBe('+$1.250.000')
    expect(formatCOP(-1_250_000)).toBe('-$1.250.000')
    expect(formatCOP(2_450_000, { compact: true })).toMatch(/2[,.]5M|2[,.]4M/)
  })

  test('T3-12 (F4 x F7 x F10): Negative-amortization debt + What-if extraDebtMonthlyPayment rescue stays isolated from KV', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const kv = createMemoryStore()
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_000_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.liquidityFloor = 800_000
    state.rules.push(
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 2_500_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
    )
    const debt = makeDebt({
      id: 'neg-tc',
      name: 'Tarjeta Alta',
      kind: 'credit_card',
      balance: 6_000_000,
      monthlyPayment: 120_000,
      annualRateEA: 0.3,
      paymentDay: 10,
    })
    state.debts.push(debt)
    saveState(kv, state)

    const baseSched = generateDebtSchedule(debt, '2026-01-01', 12)
    expect(baseSched.negativeAmortization).toBe(true)
    expect(baseSched.payoffMonths).toBeNull()
    expect(baseSched.rows[baseSched.rows.length - 1].endingBalance).toBeGreaterThan(6_000_000)

    const sim = makeSimulation({ enabled: true, extraDebtMonthlyPayment: 530_000 })
    const simProj = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 365,
      simulation: sim,
    })
    const simDebtEvents = simProj.timelineEvents.filter((e) => e.debtId === 'neg-tc')
    expect(simDebtEvents.length).toBe(11)

    // Base saved debt in KV remains unchanged (negativeAmortization: true)
    const saved = loadState(kv, '2026-01-01')
    expect(generateDebtSchedule(saved.debts[0], '2026-01-01').negativeAmortization).toBe(true)
  })

  test('T3-13 (F8 x F4 x F14): Overdue uncollected receivable vs collected vs rescheduled', () => {
    const state = makeEmptyState('2026-05-15')
    setPocketBalance(state, 'operating', 1_000_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    const rec = makeReceivable({
      id: 'rec-overdue',
      debtor: 'Carlos',
      title: 'Venta bici',
      amount: 750_000,
      expectedDateISO: '2026-05-01',
      includedInProjection: true,
      collected: false,
    })
    state.receivables.push(rec)

    const overdueRes = projectCashFlow(state, { startDateISO: '2026-05-15', horizonDays: 90 })
    expect(overdueRes.points[0].total).toBe(1_750_000)
    expect(overdueRes.projectedEndTotal).toBe(1_750_000)

    rec.collected = true
    const collectedRes = projectCashFlow(state, { startDateISO: '2026-05-15', horizonDays: 90 })
    expect(collectedRes.projectedEndTotal).toBe(1_000_000)

    rec.collected = false
    rec.expectedDateISO = '2026-05-25'
    const rescheduledRes = projectCashFlow(state, { startDateISO: '2026-05-15', horizonDays: 90 })
    expect(expectPointAtDate(rescheduledRes, '2026-05-25').total).toBe(1_750_000)
    expect(rescheduledRes.projectedEndTotal).toBe(1_750_000)
    expect(
      rescheduledRes.timelineEvents.some((e) => e.dateISO === '2026-05-25' && e.amount === 750_000),
    ).toBe(true)
  })

  test('T3-14 (F5 x F6 x F10): Expense draining Bolsillo remunerado to <= $0 halts daily yield and triggers floor breach', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 600_000)
    setPocketBalance(state, 'remunerated', 1_000_000)
    setPocketRate(state, 'remunerated', 0.12)
    state.liquidityFloor = 500_000
    state.rules.push(
      makeRule({
        id: 'retiro',
        title: 'Retiro programado',
        kind: 'expense',
        amount: 1_200_000,
        frequency: 'once',
        startDateISO: '2026-01-10',
        pocketId: 'remunerated',
      }),
    )

    const res = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 60 })
    expect(pointRemunerated(expectPointAtDate(res, '2026-01-09'))).toBeGreaterThan(1_000_000)

    const jan10 = expectPointAtDate(res, '2026-01-10')
    expect(pointRemunerated(jan10)).toBeLessThan(0)
    expect(jan10.total).toBeLessThan(500_000)
    expect(res.floorBreaches.length).toBeGreaterThan(0)
    expect(res.floorBreaches[0].dateISO).toBe('2026-01-10')

    // No further negative compounding after Jan 10
    const jan11 = expectPointAtDate(res, '2026-01-11')
    const mar01 = expectPointAtDate(res, '2026-03-01')
    expect(pointRemunerated(mar01)).toBe(pointRemunerated(jan11))
  })

  test('T3-15 (F10 x F13): Horizon switch (90d vs 365d) + What-if curve reveals breach outside 90d inside 365d', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_500_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    state.liquidityFloor = 1_500_000
    state.rules.push(
      makeRule({
        id: 'inc',
        title: 'Ingreso',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'exp',
        title: 'Gasto',
        kind: 'expense',
        amount: 2_300_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 20,
      }),
    )

    const res90 = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    expect(res90.floorBreaches).toEqual([])
    expect(res90.lowestPoint!.total).toBeGreaterThanOrEqual(1_600_000)

    const res365 = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 365 })
    expect(res365.floorBreaches.length).toBeGreaterThan(0)
    expect(res365.floorBreaches[0].dateISO).toBe('2026-04-20')
    expect(res365.lowestPoint!.total).toBeLessThan(0)

    const sim = makeSimulation({ enabled: true, extraMonthlyIncome: 400_000 })
    const sim365 = projectCashFlow(state, {
      startDateISO: '2026-01-01',
      horizonDays: 365,
      simulation: sim,
    })
    expect(sim365.floorBreaches).toEqual([])
    expect(sim365.projectedEndTotal).toBeGreaterThan(res365.projectedEndTotal)
  })

  test('T3-16 (F6 x F14): skipped exception on monthly_buffer + paidOccurrenceKeys + rule deactivation cleanup', () => {
    const state = makeEmptyState('2026-01-01')
    setPocketBalance(state, 'operating', 2_000_000)
    setPocketBalance(state, 'remunerated', 0)
    setPocketRate(state, 'remunerated', 0)
    const rule = makeRule({
      id: 'r-buf',
      title: 'Colchón salidas',
      kind: 'expense',
      amount: 400_000,
      frequency: 'monthly_buffer',
      startDateISO: '2026-01-01',
      dayOfMonth: 25,
    })
    state.rules.push(rule)
    state.paidOccurrenceKeys['r-buf:2026-01-25'] = true
    state.exceptions['r-buf:2026-02-25'] = {
      key: 'r-buf:2026-02-25',
      ruleId: 'r-buf',
      originalDateISO: '2026-02-25',
      skipped: true,
    }

    const activeRes = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    expect(activeRes.projectedEndTotal).toBe(1_600_000)

    rule.active = false
    const inactiveRes = projectCashFlow(state, { startDateISO: '2026-01-01', horizonDays: 90 })
    expect(inactiveRes.projectedEndTotal).toBe(2_000_000)
    expect(inactiveRes.timelineEvents).toHaveLength(1)
    expect(inactiveRes.timelineEvents[0]?.key).toBe('r-buf:2026-01-25')
    expect(inactiveRes.timelineEvents[0]?.paid).toBe(true)
  })

  test('T3-17 (F1 x F3 x F17): Static NitroUI compliance across layout/style, banned deps, Flujo tokens & 4-tab navigation', async () => {
    const allSrc = listTsFiles('src')
    expect(allSrc.length).toBeGreaterThan(0)

    for (const file of allSrc) {
      const imports = scanImports(file)
      for (const imp of imports) {
        for (const banned of BANNED_PACKAGES) {
          if (typeof banned === 'string') {
            expect(imp.path === banned || imp.path.startsWith(`${banned}/`)).toBe(false)
          } else {
            expect(banned.test(imp.path)).toBe(false)
          }
        }
      }
    }

    const uiFiles = [
      ...listTsFiles('src/components'),
      ...listTsFiles('src/screens'),
      ...listTsFiles('src/navigation'),
      'src/App.tsx',
    ]
    for (const file of uiFiles) {
      for (const block of extractJsxObjectLiteralProps(file, 'layout')) {
        for (const key of block.keys) {
          expect(LAYOUT_ALLOWED_KEYS.has(key)).toBe(true)
        }
      }
      for (const block of extractJsxObjectLiteralProps(file, 'style')) {
        for (const key of block.keys) {
          expect(STYLE_ALLOWED_KEYS.has(key)).toBe(true)
        }
      }
    }

    const navSrc = stripComments(readProjectFile('src/navigation/RootNavigator.tsx'))
    expect(navSrc).toContain('createBottomTabNavigator')
    expect(navSrc).toContain('createStackNavigator')
    expect(navSrc).toContain('androidBackTransition')
    expect(navSrc).toContain('onAndroidBackPress')
    expect(navSrc).toContain('sharedElementId')
  })

  test('T3-18 (F13 x F4 x F10): ProjectionChart handles empty/flat/negative deficit series + DashPathEffect & PanGestureRecognizer', () => {
    const empty = makeEmptyState('2026-01-01')
    const emptyProj = projectCashFlow(empty, { startDateISO: '2026-01-01', horizonDays: 30 })
    expect(emptyProj.points.every((p) => p.total === 0)).toBe(true)

    const deficit = makeEmptyState('2026-01-01')
    setPocketBalance(deficit, 'operating', 500_000)
    deficit.liquidityFloor = 300_000
    deficit.rules.push(
      makeRule({
        id: 'drop',
        title: 'Déficit',
        kind: 'expense',
        amount: 1_250_000,
        frequency: 'once',
        startDateISO: '2026-01-10',
      }),
    )
    const deficitProj = projectCashFlow(deficit, { startDateISO: '2026-01-01', horizonDays: 30 })
    expect(expectPointAtDate(deficitProj, '2026-01-10').total).toBe(-750_000)
    expect(deficitProj.floorBreaches.length).toBeGreaterThan(0)

    const chartSrc = stripComments(readProjectFile('src/components/ProjectionChart.tsx'))
    expect(chartSrc).toContain('composite="texture"')
    expect(chartSrc).toContain('DashPathEffect')
    expect(chartSrc).toContain('scrubGuideRef.current?.setTranslation(')
    expect(chartSrc).toContain('scrubDotRef.current?.setTranslation(')
    expect(chartSrc).toContain('simDotRef.current?.setTranslation(')
    expect(chartSrc).toContain('scrubGuideRef.current?.setHidden(true)')
    expect(chartSrc).toContain('scrubDotRef.current?.setHidden(true)')
    expect(chartSrc).toContain('simDotRef.current?.setHidden(true)')
    expect(chartSrc).toContain('PanGestureRecognizer')
    expect(chartSrc).toContain('translation(')
    expect(chartSrc).toContain('locationInAttachedView()')
  })

  test('T3-19 (F14 x F15 x F16 x F2): Spanish timeline formatting, unique ListDataSource keys & navigation route contracts', () => {
    const sample = createSampleFinancialState('2026-01-01')
    const res = projectCashFlow(sample, { startDateISO: '2026-01-01', horizonDays: 365 })
    const monthLabel = formatSpanishDate('2026-01-15', 'monthYear')
    expect(monthLabel.toLowerCase()).toContain('enero')
    expect(monthLabel).not.toMatch(
      /january|february|march|april|may|june|july|august|september|october|november|december/i,
    )

    const keys = res.timelineEvents.map((e) => (e as unknown as Record<string, string>).key ?? e.id)
    expect(new Set(keys).size).toBe(res.timelineEvents.length)

    const navTypes = stripComments(readProjectFile('src/navigation/types.ts'))
    for (const requiredKey of [
      'occurrenceKey',
      'ruleId',
      'originalDateISO',
      'debtId',
      'receivableId',
    ]) {
      expect(navTypes).toContain(requiredKey)
    }
    const timelineSrc = stripComments(
      readProjectFile('src/screens/timeline/LineaTemporalScreen.tsx'),
    )
    expect(timelineSrc).toContain('createListDataSource')
    expect(timelineSrc).toContain('isContentEqualByType')
  })

  test('T3-20 (F9 x F11 x F12): End-to-end persistence chain: Reconcile today -> Sync KV write -> JSON export -> Fresh store re-hydration', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const storeA = createMemoryStore()
    let stateA = makeEmptyState('2026-04-01')
    stateA.rules.push(
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'monthly',
        startDateISO: '2026-04-01',
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_200_000,
        frequency: 'monthly',
        startDateISO: '2026-04-01',
        dayOfMonth: 5,
      }),
    )

    stateA = reconcileRealBalanceToday(
      stateA,
      { pocketBalances: { operating: 3_125_000 } },
      '2026-04-10',
    )
    saveState(storeA, stateA)

    // Immediately available synchronously in Store A
    const loadedA = loadState(storeA, '2026-04-10')
    expect(pocketBalanceOf(loadedA, 'operating')).toBe(3_125_000)
    expect(loadedA.lastReconciledAt).toBe(stateA.lastReconciledAt)

    const projA = projectCashFlow(loadedA, { startDateISO: '2026-04-10', horizonDays: 365 })
    const exported = exportBackupJson(loadedA)

    // Cold device B
    const storeB = createMemoryStore()
    const imported = importBackupJson(exported)
    expect(imported.ok).toBe(true)
    if (!imported.ok) throw new Error(imported.error)

    saveState(storeB, imported.state)
    const loadedB = loadState(storeB, '2026-04-10')
    const projB = projectCashFlow(loadedB, { startDateISO: '2026-04-10', horizonDays: 365 })

    expect(loadedB).toEqual(loadedA)
    expect(projB.projectedEndTotal).toBe(projA.projectedEndTotal)
    expect(projB.lowestPoint).toEqual(projA.lowestPoint)
  })
})
