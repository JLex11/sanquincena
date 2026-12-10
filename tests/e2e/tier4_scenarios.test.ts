import { describe, expect, test } from 'bun:test'
import { generateDebtSchedule, simulateExtraDebtPayment } from '../../src/domain/amortization'
import {
  createEmptyFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../../src/domain/backup'
import { pocketBalance } from '../../src/domain/pockets'
import { projectCashFlow } from '../../src/domain/projection'
import { reconcileRealBalanceToday } from '../../src/domain/reconciliation'
import type { AppPreferences, DailyProjectionPoint, FinancialState } from '../../src/domain/types'
import { createMemoryStore, type SyncKeyValueStore } from '../../src/storage/kv'
import * as repoModule from '../../src/storage/repository'
import {
  expectClose,
  expectPointAtDate,
  expectValidProjection,
  makeDebt,
  makeEmptyState,
  makeReceivable,
  makeRule,
  makeSimulation,
  makeTransfer,
} from './helpers'

function pointPocketBalance(p: DailyProjectionPoint, pocketId: string): number {
  return p.pocketBalances[pocketId] ?? 0
}

/** Sets balances by pocket id on the dynamic v3 pocket list. */
function setPocketBalance(
  state: FinancialState,
  pocketId: string,
  balance: number,
  rateEA?: number,
): void {
  let found = false
  state.pockets = state.pockets.map((pocket) => {
    if (pocket.id !== pocketId) return pocket
    found = true
    return { ...pocket, balance, ...(rateEA === undefined ? {} : { rateEA }) }
  })
  if (!found) throw new Error(`Missing pocket ${pocketId}`)
}

function addPocketBalance(state: FinancialState, pocketId: string, delta: number): void {
  setPocketBalance(state, pocketId, pocketBalance(state, pocketId) + delta)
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

describe('Tier 4 — Real-World 12-Month Colombian User Scenarios (Scenarios 1..6)', () => {
  test('Scenario 1: Salaried Colombian employee (Quincenas + Primas + Colchón + Card payoff + Extra Abono)', () => {
    const startDateISO = '2026-01-01'
    const state = makeEmptyState(startDateISO)
    state.initialized = true
    setPocketBalance(state, 'operating', 1_200_000)
    setPocketBalance(state, 'remunerated', 3_000_000, 0.11)
    state.liquidityFloor = 1_500_000
    state.rules = [
      makeRule({
        id: 'q1',
        title: 'Quincena 1',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'q2',
        title: 'Quincena 2',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 30,
      }),
      makeRule({
        id: 'prima',
        title: 'Prima legal',
        kind: 'income',
        amount: 2_300_000,
        frequency: 'semiannual',
        startDateISO,
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
      }),
      makeRule({
        id: 'arr',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_650_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 2,
      }),
      makeRule({
        id: 'serv',
        title: 'Servicios e internet',
        kind: 'expense',
        amount: 380_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 10,
      }),
      makeRule({
        id: 'col',
        title: 'Colchón gastos variables',
        kind: 'expense',
        amount: 950_000,
        frequency: 'monthly_buffer',
        startDateISO,
        dayOfMonth: 20,
      }),
    ]
    const card = makeDebt({
      id: 'tc-bancolombia',
      name: 'Tarjeta Bancolombia',
      kind: 'credit_card',
      balance: 2_400_000,
      monthlyPayment: 450_000,
      annualRateEA: 0.28,
      cutoffDay: 20,
      paymentDay: 5,
    })
    state.debts = [card]

    // Step 1: Baseline 365-day projection + debt schedule
    const schedBase = generateDebtSchedule(card, startDateISO)
    expect(schedBase.payoffMonths).toBe(6)
    expectClose(schedBase.totalInterest, 171_044, 50)
    expect(schedBase.rows[5].payment).toBeLessThan(450_000)
    expect(schedBase.rows[5].endingBalance).toBe(0)

    const baseProj = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expectValidProjection(baseProj, 365)

    const q2Events = baseProj.timelineEvents.filter((e) => e.ruleId === 'q2').map((e) => e.dateISO)
    expect(q2Events).toContain('2026-02-28')

    const primaEvents = baseProj.timelineEvents
      .filter((e) => e.ruleId === 'prima')
      .map((e) => e.dateISO)
    expect(primaEvents).toEqual(['2026-06-15', '2026-12-15'])

    const cardEventsBase = baseProj.timelineEvents.filter((e) => e.debtId === 'tc-bancolombia')
    expect(cardEventsBase.length).toBe(6)

    expect(baseProj.floorBreaches).toEqual([])
    expect(baseProj.lowestPoint!.dateISO).toBe('2026-01-10')
    expectClose(baseProj.lowestPoint!.total, 1_728_590, 1_000)
    expectClose(baseProj.projectedTotalInterestEarned, 330_000, 1_500)
    expectClose(baseProj.projectedEndTotal, 25_998_956, 3_000)

    // Step 2: Extra payment simulator ($900.000)
    const simExtra = simulateExtraDebtPayment(card, 900_000, startDateISO)
    expect(simExtra.baselineMonths).toBe(6)
    expect(simExtra.simulatedMonths).toBe(4)
    expect(simExtra.monthsSaved).toBe(2)
    expectClose(simExtra.interestSaved, 99_294, 50)

    // Step 3: Record $900.000 extra payment deducted from operating pocket on Jan 1
    addPocketBalance(state, 'operating', -900_000)
    card.balance -= 900_000
    card.extraPayments.push({
      id: 'ep-1',
      dateISO: '2026-01-01',
      amount: 900_000,
      deductFromOperating: true,
    })

    const afterProj = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    const cardEventsAfter = afterProj.timelineEvents.filter((e) => e.debtId === 'tc-bancolombia')
    expect(cardEventsAfter.length).toBe(4)
    expect(cardEventsAfter[3].dateISO).toBe('2026-04-05')
    expect(afterProj.floorBreaches.length).toBeGreaterThan(0)
    expect(afterProj.lowestPoint!.total).toBeLessThan(1_500_000)
  })

  test('Scenario 2: Freelancer with irregular income, floor breach alert, What-if rescue & Me deben toggle', () => {
    const { saveState, loadState } = resolveRepositoryAdapter()
    const kv = createMemoryStore()
    const startDateISO = '2026-03-01'

    const state = makeEmptyState(startDateISO)
    state.initialized = true
    setPocketBalance(state, 'operating', 2_500_000)
    setPocketBalance(state, 'remunerated', 1_000_000, 0.1)
    state.liquidityFloor = 1_500_000
    state.rules = [
      makeRule({
        id: 'ret',
        title: 'Retainer Cliente Fijo',
        kind: 'income',
        amount: 1_800_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 28,
      }),
      makeRule({
        id: 'pq1',
        title: 'Proyecto Q1',
        kind: 'income',
        amount: 2_000_000,
        frequency: 'once',
        startDateISO: '2026-03-20',
      }),
      makeRule({
        id: 'pq2',
        title: 'Proyecto Q2',
        kind: 'income',
        amount: 2_500_000,
        frequency: 'once',
        startDateISO: '2026-06-15',
      }),
      makeRule({
        id: 'pq3',
        title: 'Proyecto Q3',
        kind: 'income',
        amount: 3_000_000,
        frequency: 'once',
        startDateISO: '2026-09-15',
      }),
      makeRule({
        id: 'pq4',
        title: 'Proyecto Q4',
        kind: 'income',
        amount: 3_200_000,
        frequency: 'once',
        startDateISO: '2026-12-10',
      }),
      makeRule({
        id: 'arr',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_400_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 5,
      }),
      makeRule({
        id: 'pila',
        title: 'Seguridad social (PILA)',
        kind: 'expense',
        amount: 450_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 12,
      }),
      makeRule({
        id: 'col',
        title: 'Colchón variables',
        kind: 'expense',
        amount: 750_000,
        frequency: 'monthly_buffer',
        startDateISO,
        dayOfMonth: 25,
      }),
    ]
    const rec = makeReceivable({
      id: 'rec-techsas',
      debtor: 'TechSAS',
      title: 'Landing rediseño',
      amount: 1_800_000,
      expectedDateISO: '2026-04-20',
      includedInProjection: false,
      collected: false,
    })
    state.receivables = [rec]
    saveState(kv, state)

    // Step 1: Base projection
    const baseProj = projectCashFlow(loadState(kv, startDateISO), {
      startDateISO,
      horizonDays: 365,
    })
    expectValidProjection(baseProj, 365)
    expect(baseProj.floorBreaches.length).toBeGreaterThan(0)
    expect(baseProj.floorBreaches[0].dateISO).toBe('2026-05-25')
    expect(baseProj.lowestPoint!.dateISO).toBe('2026-06-12')
    expectClose(baseProj.lowestPoint!.total, 1_277_529, 1_000)
    expectClose(baseProj.projectedEndTotal, 4_700_000, 1_500)

    // Step 2: What-if rescue plan (+$1.000.000/mo)
    const sim = makeSimulation({ enabled: true, extraMonthlyIncome: 1_000_000 })
    const simProj = projectCashFlow(loadState(kv, startDateISO), {
      startDateISO,
      horizonDays: 365,
      simulation: sim,
    })
    expect(simProj.floorBreaches).toEqual([])
    expect(simProj.lowestPoint!.total).toBeGreaterThanOrEqual(2_600_000)
    expectClose(simProj.projectedEndTotal, 16_700_000, 2_500)

    // Verify saved state in KV still breaches floor (What-if isolated)
    const persistedCheck = projectCashFlow(loadState(kv, startDateISO), {
      startDateISO,
      horizonDays: 365,
    })
    expect(persistedCheck.floorBreaches.length).toBeGreaterThan(0)

    // Step 3: Toggle "Me deben" includedInProjection = true
    rec.includedInProjection = true
    saveState(kv, state)
    const withRec = projectCashFlow(loadState(kv, startDateISO), { startDateISO, horizonDays: 365 })
    expect(withRec.floorBreaches).toEqual([])
    expect(withRec.lowestPoint!.dateISO).toBe('2026-03-12')
    expectClose(withRec.lowestPoint!.total, 1_653_138, 1_000)
    expectClose(withRec.projectedEndTotal, 6_500_000, 1_500)
  })

  test('Scenario 3: Mid-month bank reconciliation + skipped/moved exceptions + paid toggle tracking', () => {
    const startDateISO = '2026-04-15'
    let state = makeEmptyState(startDateISO)
    setPocketBalance(state, 'operating', 900_000)
    setPocketBalance(state, 'remunerated', 1_500_000, 0.105)
    state.liquidityFloor = 1_200_000
    state.rules = [
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 4_200_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 30,
      }),
      makeRule({
        id: 'arr',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_600_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 20,
      }),
      makeRule({
        id: 'serv',
        title: 'Servicios públicos',
        kind: 'expense',
        amount: 350_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 18,
      }),
      makeRule({
        id: 'merc',
        title: 'Mercado',
        kind: 'expense',
        amount: 700_000,
        frequency: 'monthly',
        startDateISO: '2026-01-01',
        dayOfMonth: 25,
      }),
    ]

    state = reconcileRealBalanceToday(
      state,
      { pocketBalances: { operating: 2_400_000 } },
      startDateISO,
    )
    expect(pocketBalance(state, 'operating')).toBe(2_400_000)
    expect(pocketBalance(state, 'remunerated')).toBe(1_500_000)
    expect(typeof state.lastReconciledAt).toBe('string')

    // The adjustment is mirrored in the ledger as per-pocket signed deltas.
    const adjustment = state.ledger?.[(state.ledger?.length ?? 0) - 1]
    expect(adjustment?.kind).toBe('balance_adjustment')
    expect(adjustment?.pocketDeltas).toEqual({ operating: 1_500_000 })
    expect(adjustment?.amount).toBe(1_500_000)

    // Recovering the total balance keeps the other pockets and only realigns operating.
    const totalReconciled = reconcileRealBalanceToday(
      state,
      { totalBalance: 3_900_000 },
      startDateISO,
    )
    expect(pocketBalance(totalReconciled, 'operating')).toBe(2_400_000)
    expect(pocketBalance(totalReconciled, 'remunerated')).toBe(1_500_000)
    state = totalReconciled

    state.exceptions['serv:2026-04-18'] = {
      key: 'serv:2026-04-18',
      ruleId: 'serv',
      originalDateISO: '2026-04-18',
      skipped: true,
    }
    state.exceptions['arr:2026-04-20'] = {
      key: 'arr:2026-04-20',
      ruleId: 'arr',
      originalDateISO: '2026-04-20',
      overrideAmount: 1_750_000,
      overrideDateISO: '2026-05-02',
    }
    state.paidOccurrenceKeys['merc:2026-04-25'] = true

    const proj = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expectValidProjection(proj, 365)

    const aprEvents = proj.timelineEvents.filter((e) => e.dateISO.startsWith('2026-04'))
    expect(aprEvents.some((e) => e.ruleId === 'arr')).toBe(false)
    const aprServ = aprEvents.find((e) => e.ruleId === 'serv')
    if (aprServ) expect(aprServ.skipped).toBe(true)
    const aprMerc = aprEvents.find((e) => e.ruleId === 'merc')
    expect(aprMerc?.paid).toBe(true)

    // Neither skipped Servicios nor paid Mercado reduces April balance
    expect(expectPointAtDate(proj, '2026-04-25').total).toBeGreaterThanOrEqual(3_900_000)

    const mayArr = proj.timelineEvents.filter(
      (e) => e.ruleId === 'arr' && e.dateISO.startsWith('2026-05'),
    )
    expect(mayArr.map((e) => e.dateISO)).toEqual(['2026-05-02', '2026-05-20'])
    expect(Math.abs(mayArr[0].amount)).toBe(1_750_000)
    expect(Math.abs(mayArr[1].amount)).toBe(1_600_000)

    expectClose(proj.projectedTotalInterestEarned, 157_500, 1_500)
    expectClose(proj.projectedEndTotal, 23_557_500, 2_500)
  })

  test('Scenario 4: Debt snowball payoff freeing monthly cashflow transferred into 11% E.A. pocket', () => {
    const startDateISO = '2026-01-01'
    const state = makeEmptyState(startDateISO)
    state.initialized = true
    setPocketBalance(state, 'operating', 3_000_000)
    setPocketBalance(state, 'remunerated', 2_000_000, 0.11)
    state.liquidityFloor = 1_000_000
    state.rules = [
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 4_500_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'hog',
        title: 'Gastos hogar',
        kind: 'expense',
        amount: 2_200_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 2,
      }),
    ]
    const nubank = makeDebt({
      id: 'd-nubank',
      name: 'Tarjeta Nubank',
      kind: 'credit_card',
      balance: 1_800_000,
      monthlyPayment: 500_000,
      annualRateEA: 0.29,
      cutoffDay: 25,
      paymentDay: 10,
    })
    const libre = makeDebt({
      id: 'd-libre',
      name: 'Crédito Libre Inversión',
      kind: 'loan',
      balance: 4_500_000,
      monthlyPayment: 450_000,
      annualRateEA: 0.18,
      cutoffDay: 1,
      paymentDay: 15,
    })
    state.debts = [nubank, libre]

    const schedNubank = generateDebtSchedule(nubank, startDateISO)
    expect(schedNubank.payoffMonths).toBe(4)
    expectClose(schedNubank.totalInterest, 94_191, 50)

    const schedLibre = generateDebtSchedule(libre, startDateISO)
    expect(schedLibre.payoffMonths).toBe(11)
    expectClose(schedLibre.totalInterest, 378_797, 100)

    // Step 1: No transfers
    const noTransferProj = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expect(noTransferProj.timelineEvents.filter((e) => e.debtId === 'd-nubank').length).toBe(4)
    expect(noTransferProj.timelineEvents.filter((e) => e.debtId === 'd-libre').length).toBe(11)
    expectClose(noTransferProj.projectedTotalInterestEarned, 220_000, 1_000)
    expectClose(noTransferProj.projectedEndTotal, 26_047_012, 2_500)

    // Step 2: 8 monthly $500k transfers May-Dec after Nubank pays off in April
    for (let month = 5; month <= 12; month++) {
      const mm = String(month).padStart(2, '0')
      state.transfers.push(
        makeTransfer({
          id: `snowball-${mm}`,
          from: 'operating',
          to: 'remunerated',
          amount: 500_000,
          dateISO: `2026-${mm}-16`,
          note: 'Bola de nieve a bolsillo',
        }),
      )
    }

    const withTransferProj = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    const lastPt = withTransferProj.points[withTransferProj.points.length - 1]
    expectClose(pointPocketBalance(lastPt, 'remunerated'), 6_363_711, 2_500)
    expectClose(withTransferProj.projectedTotalInterestEarned, 363_711, 2_500)
    expect(
      withTransferProj.projectedTotalInterestEarned - noTransferProj.projectedTotalInterestEarned,
    ).toBeGreaterThan(140_000)
    expectClose(withTransferProj.projectedEndTotal, 26_190_723, 2_500)
  })

  test('Scenario 5: Backup export -> device reset -> invalid import rejection -> full restore & bit-for-bit projection match', () => {
    const { saveState, loadState, savePrefs, loadPrefs } = resolveRepositoryAdapter()
    const startDateISO = '2026-01-01'

    const stateA = makeEmptyState(startDateISO)
    stateA.initialized = true
    stateA.lastReconciledAt = '2026-01-01T14:30:00Z'
    setPocketBalance(stateA, 'operating', 2_150_000)
    setPocketBalance(stateA, 'remunerated', 6_500_000, 0.115)
    stateA.liquidityFloor = 1_800_000
    stateA.rules = [
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 5_200_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 31,
      }),
      makeRule({
        id: 'pri',
        title: 'Prima',
        kind: 'income',
        amount: 2_600_000,
        frequency: 'semiannual',
        startDateISO,
        dayOfMonth: 15,
        semiannualMonths: [6, 12],
      }),
      makeRule({
        id: 'arr',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_900_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 5,
      }),
      makeRule({
        id: 'col',
        title: 'Colchón',
        kind: 'expense',
        amount: 850_000,
        frequency: 'monthly_buffer',
        startDateISO,
        dayOfMonth: 20,
      }),
      makeRule({
        id: 'mat',
        title: 'Matrícula posgrado',
        kind: 'expense',
        amount: 3_200_000,
        frequency: 'once',
        startDateISO: '2026-07-10',
      }),
    ]
    stateA.exceptions = {
      'arr:2026-02-05': {
        key: 'arr:2026-02-05',
        ruleId: 'arr',
        originalDateISO: '2026-02-05',
        overrideAmount: 2_050_000,
        overrideDateISO: '2026-02-07',
      },
      'col:2026-01-20': {
        key: 'col:2026-01-20',
        ruleId: 'col',
        originalDateISO: '2026-01-20',
        skipped: true,
      },
    }
    stateA.paidOccurrenceKeys = { 'arr:2026-01-05': true }
    stateA.transfers = [
      makeTransfer({
        id: 't1',
        from: 'operating',
        to: 'remunerated',
        amount: 1_000_000,
        dateISO: '2026-06-20',
        note: 'Prima ahorro',
      }),
    ]
    stateA.debts = [
      makeDebt({
        id: 'd1',
        name: 'Vehículo',
        kind: 'loan',
        balance: 8_000_000,
        monthlyPayment: 850_000,
        annualRateEA: 0.165,
        cutoffDay: 1,
        paymentDay: 12,
        extraPayments: [
          { id: 'ep1', dateISO: '2026-01-01', amount: 500_000, deductFromOperating: false },
        ],
      }),
    ]
    stateA.receivables = [
      makeReceivable({
        id: 'r1',
        debtor: 'Hermana',
        title: 'Tiquetes',
        amount: 950_000,
        expectedDateISO: '2026-03-15',
      }),
    ]
    const prefsA: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 365,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: false,
    }

    const kvA = createMemoryStore()
    saveState(kvA, stateA)
    savePrefs(kvA, prefsA)
    const baselineProj = projectCashFlow(loadState(kvA, startDateISO), {
      startDateISO,
      horizonDays: 365,
    })
    const exportedJson = exportBackupJson(stateA, prefsA)
    expect((JSON.parse(exportedJson) as { schemaVersion: number }).schemaVersion).toBe(4)

    // Total reset on Device A
    kvA.clearAll()
    saveState(kvA, createEmptyFinancialState(startDateISO))
    const resetState = loadState(kvA, startDateISO)
    expect(resetState.initialized).toBe(false)
    expect(pocketBalance(resetState, 'operating')).toBe(0)
    expect(pocketBalance(resetState, 'remunerated')).toBe(0)
    expect(resetState.rules).toEqual([])
    expect(resetState.debts).toEqual([])
    expect(resetState.receivables).toEqual([])
    expect(resetState.transfers).toEqual([])

    // Device B: reject corrupt JSON first, then import valid backup
    const kvB = createMemoryStore()
    saveState(kvB, createEmptyFinancialState(startDateISO))
    expect(importBackupJson('{corrupt').ok).toBe(false)
    // v1/v2 documents are rejected, there is no migration path into v3.
    const legacyV2 = JSON.stringify({
      ...(JSON.parse(exportedJson) as Record<string, unknown>),
      schemaVersion: 2,
    })
    expect(importBackupJson(legacyV2).ok).toBe(false)
    expect(loadState(kvB, startDateISO).initialized).toBe(false)

    const imported = importBackupJson(exportedJson)
    expect(imported.ok).toBe(true)
    if (!imported.ok) throw new Error(imported.error)

    saveState(kvB, imported.state)
    if (imported.preferences) savePrefs(kvB, imported.preferences)

    const restoredState = loadState(kvB, startDateISO)
    const restoredPrefs = loadPrefs(kvB)
    expect(restoredState.schemaVersion).toBe(4)
    expect(restoredState.pockets).toEqual(stateA.pockets)
    expect(restoredState).toEqual(stateA)
    expect(restoredPrefs).toEqual(prefsA)

    const restoredProj = projectCashFlow(restoredState, { startDateISO, horizonDays: 365 })
    expect(restoredProj).toEqual(baselineProj)
  })

  test('Scenario 6: Negative-amortization card warning + extra capital payment rescue + liquidity floor resolution', () => {
    const startDateISO = '2026-02-01'
    const state = makeEmptyState(startDateISO)
    state.initialized = true
    setPocketBalance(state, 'operating', 2_500_000)
    setPocketBalance(state, 'remunerated', 500_000, 0.1)
    state.liquidityFloor = 1_200_000
    state.rules = [
      makeRule({
        id: 'sal',
        title: 'Salario',
        kind: 'income',
        amount: 3_400_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 15,
      }),
      makeRule({
        id: 'arr',
        title: 'Arriendo',
        kind: 'expense',
        amount: 1_900_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 5,
      }),
      makeRule({
        id: 'hog',
        title: 'Gastos hogar',
        kind: 'expense',
        amount: 1_400_000,
        frequency: 'monthly',
        startDateISO,
        dayOfMonth: 20,
      }),
    ]
    const card = makeDebt({
      id: 'tc-almacen',
      name: 'Tarjeta Almacén',
      kind: 'credit_card',
      balance: 2_500_000,
      monthlyPayment: 55_000,
      annualRateEA: 0.32,
      cutoffDay: 22,
      paymentDay: 10,
    })
    state.debts = [card]
    const rec = makeReceivable({
      id: 'rec-reembolso',
      debtor: 'Empresa',
      title: 'Reembolso viáticos',
      amount: 800_000,
      expectedDateISO: '2026-02-04',
      includedInProjection: false,
      collected: false,
    })
    state.receivables = [rec]

    // Phase 1: Crisis detection
    const schedPhase1 = generateDebtSchedule(card, startDateISO, 12)
    expect(schedPhase1.negativeAmortization).toBe(true)
    expect(schedPhase1.payoffMonths).toBeNull()
    expect(schedPhase1.rows[11].endingBalance).toBeGreaterThan(2_500_000)

    const projPhase1 = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expectValidProjection(projPhase1, 365)
    expect(projPhase1.floorBreaches.length).toBeGreaterThan(0)
    expect(projPhase1.floorBreaches[0].dateISO).toBe('2026-02-05')
    expect(projPhase1.lowestPoint!.dateISO).toBe('2026-02-10')
    expectClose(projPhase1.lowestPoint!.total, 1_046_307, 1_000)

    // Phase 2: $2.000.000 extra capital payment (external funds -> balance becomes 500_000)
    card.balance = 500_000
    card.extraPayments.push({
      id: 'ep-rescue',
      dateISO: startDateISO,
      amount: 2_000_000,
      deductFromOperating: false,
    })
    const schedPhase2 = generateDebtSchedule(card, startDateISO)
    expect(schedPhase2.negativeAmortization).toBe(false)
    expect(schedPhase2.payoffMonths).toBe(11)
    expectClose(schedPhase2.totalInterest, 68_890, 100)

    const projPhase2 = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expect(projPhase2.timelineEvents.filter((e) => e.debtId === 'tc-almacen').length).toBe(11)
    expectClose(projPhase2.projectedEndTotal, 3_681_110, 2_000)

    // Phase 3: Include receivable ($800.000 on 2026-02-04) resolves all floor breaches
    rec.includedInProjection = true
    const projPhase3 = projectCashFlow(state, { startDateISO, horizonDays: 365 })
    expect(projPhase3.floorBreaches).toEqual([])
    expectClose(projPhase3.lowestPoint!.total, 1_846_307, 1_000)
    expectClose(projPhase3.projectedEndTotal, 4_481_110, 2_000)
  })
})
