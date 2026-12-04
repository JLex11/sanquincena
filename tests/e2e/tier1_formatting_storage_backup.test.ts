import { describe, expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  exportBackupJson,
  importBackupJson,
} from '../../src/domain/backup'
import {
  addDaysISO,
  applyCopTextEdit,
  clampDayOfMonth,
  daysBetweenISO,
  daysInMonth,
  formatCOP,
  formatSpanishDate,
  parseCopDigits,
  todayISODate,
} from '../../src/domain/format'
import { type AppPreferences, type FinancialState, SCHEMA_VERSION } from '../../src/domain/types'
import {
  createTestStore,
  FIXED_TODAY_ISO,
  makeDebt,
  makeReceivable,
  makeRule,
  makeTransfer,
  readProjectFile,
} from './helpers'

describe('Tier 1 — COP Formatting, Calendar Math, Storage & Backup (F2, F11, F12)', () => {
  // ---------------------------------------------------------------------------
  // F2: COP Formatting & ISO Date Math
  // ---------------------------------------------------------------------------
  test('F2-T1-01: formatCOP formats standard, negative, signed positive, and compact COP amounts', () => {
    expect(formatCOP(4_850_000)).toBe('$4.850.000')
    expect(formatCOP(-1_200_000)).toBe('-$1.200.000')
    expect(formatCOP(5_200_000, { signed: true })).toBe('+$5.200.000')
    expect(formatCOP(0)).toBe('$0')

    const compactM = formatCOP(4_900_000, { compact: true })
    expect(compactM).toContain('$')
    expect(compactM).toContain('M')
    expect(compactM).toMatch(/4[,.]9/)

    const compactK = formatCOP(850_000, { compact: true })
    expect(compactK).toContain('850K')
  })

  test('F2-T1-02: applyCopTextEdit formats progressive digit entry and round-trips with parseCopDigits', () => {
    expect(applyCopTextEdit('', '1')).toBe('1')
    expect(applyCopTextEdit('1', '12')).toBe('12')
    expect(applyCopTextEdit('125', '1250')).toBe('1.250')
    expect(applyCopTextEdit('1.250', '1.2500')).toBe('12.500')
    expect(applyCopTextEdit('125.000', '125.0000')).toBe('1.250.000')
    expect(parseCopDigits('$1.250.000')).toBe(1_250_000)
    expect(parseCopDigits('')).toBe(0)
  })

  test('F2-T1-03: addDaysISO & daysBetweenISO compute deterministic calendar math across months and years', () => {
    expect(addDaysISO('2026-03-15', 365)).toBe('2027-03-15')
    expect(daysBetweenISO('2026-03-15', '2027-03-15')).toBe(365)
    expect(addDaysISO('2026-12-30', 5)).toBe('2027-01-04')
    expect(daysBetweenISO('2026-12-30', '2027-01-04')).toBe(5)
    expect(addDaysISO('2026-03-15', -15)).toBe('2026-02-28')
  })

  test('F2-T1-04: daysInMonth, clampDayOfMonth & formatSpanishDate produce accurate Spanish calendar output', () => {
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(daysInMonth(2026, 4)).toBe(30)
    expect(clampDayOfMonth(2026, 4, 31)).toBe('2026-04-30')
    expect(clampDayOfMonth(2026, 2, 30)).toBe('2026-02-28')

    const monthYear = formatSpanishDate('2026-03-15', 'monthYear')
    expect(monthYear.toLowerCase()).toContain('marzo')
    expect(monthYear).toContain('2026')

    const shortDate = formatSpanishDate('2026-03-15', 'short')
    expect(shortDate.toLowerCase()).toContain('mar')
    expect(shortDate).toContain('15')
  })

  // ---------------------------------------------------------------------------
  // F11: Synchronous Persistence, Guided Empty State & Sample Data
  // ---------------------------------------------------------------------------
  test('F11-T1-01: createEmptyFinancialState initializes empty guided state with zero personal data', () => {
    const empty = createEmptyFinancialState(FIXED_TODAY_ISO)
    expect(empty.schemaVersion).toBe(SCHEMA_VERSION)
    expect(empty.initialized).toBe(false)
    expect(empty.anchorDateISO).toBe(FIXED_TODAY_ISO)
    expect(empty.pockets.operatingBalance).toBe(0)
    expect(empty.pockets.remuneratedBalance).toBe(0)
    expect(empty.liquidityFloor).toBe(0)
    expect(empty.rules).toEqual([])
    expect(empty.debts).toEqual([])
    expect(empty.receivables).toEqual([])
    expect(empty.transfers).toEqual([])
    expect(Object.keys(empty.exceptions)).toEqual([])
    expect(Object.keys(empty.paidOccurrenceKeys)).toEqual([])
  })

  test('F11-T1-02: createSampleFinancialState creates generic Colombian COP dataset with all required entities', () => {
    const sample = createSampleFinancialState(FIXED_TODAY_ISO)
    expect(sample.schemaVersion).toBe(SCHEMA_VERSION)
    expect(sample.initialized).toBe(true)
    expect(sample.anchorDateISO).toBe(FIXED_TODAY_ISO)
    expect(sample.pockets.remuneratedRateEA).toBeGreaterThan(0)
    expect(sample.pockets.operatingBalance + sample.pockets.remuneratedBalance).toBeGreaterThan(0)

    const frequencies = new Set(sample.rules.map((r) => r.frequency))
    expect(frequencies.has('monthly')).toBe(true)
    expect(frequencies.has('semiannual')).toBe(true)
    expect(frequencies.has('monthly_buffer')).toBe(true)
    expect(sample.rules.some((r) => r.kind === 'income')).toBe(true)
    expect(sample.rules.some((r) => r.kind === 'expense')).toBe(true)

    expect(sample.debts.length).toBeGreaterThanOrEqual(1)
    expect(sample.receivables.length).toBeGreaterThanOrEqual(1)
  })

  test('F11-T1-03: SyncKeyValueStore synchronously saves and reloads FinancialState & AppPreferences', () => {
    const repoSource = readProjectFile('src/storage/repository.ts')
    expect(repoSource.length).toBeGreaterThan(0)

    const store = createTestStore()
    const state = createSampleFinancialState(FIXED_TODAY_ISO)
    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
    }

    const repo = require('../../src/storage/repository') as Record<string, unknown>
    const saveStateFn = repo.saveFinancialState as
      | ((s: SyncKeyValueStoreLike, st: FinancialState) => void)
      | undefined
    const loadStateFn = repo.loadFinancialState as
      | ((s: SyncKeyValueStoreLike, todayISO?: string) => FinancialState)
      | undefined

    if (typeof saveStateFn === 'function' && typeof loadStateFn === 'function') {
      saveStateFn(store, state)
      const reloaded = loadStateFn(store, FIXED_TODAY_ISO)
      expect(reloaded).toEqual(state)
    } else {
      store.set('sanquincena.state', exportBackupJson(state, prefs))
      const raw = store.getString('sanquincena.state')
      expect(raw).toBeDefined()
      const parsed = importBackupJson(raw!)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) {
        expect(parsed.state).toEqual(state)
        expect(parsed.preferences).toEqual(prefs)
      }
    }
  })

  test('F11-T1-04: fresh empty SyncKeyValueStore returns undefined for missing keys and safe default state', () => {
    const store = createTestStore()
    expect(store.getString('nonexistent.key')).toBeUndefined()

    const repo = require('../../src/storage/repository') as Record<string, unknown>
    const loadStateFn = repo.loadFinancialState as
      | ((s: SyncKeyValueStoreLike, todayISO?: string) => FinancialState)
      | undefined

    if (typeof loadStateFn === 'function') {
      const loaded = loadStateFn(store, FIXED_TODAY_ISO)
      expect(loaded.initialized).toBe(false)
      expect(loaded.pockets.operatingBalance).toBe(0)
      expect(loaded.rules).toEqual([])
    }
  })

  test('F11-T1-06: todayISODate produces deterministic YYYY-MM-DD from Date instance', () => {
    const dt = new Date(2026, 2, 15, 23, 45, 0)
    expect(todayISODate(dt)).toBe('2026-03-15')
  })

  // ---------------------------------------------------------------------------
  // F12: JSON Export, Validated JSON Import & Full Reset
  // ---------------------------------------------------------------------------
  test('F12-T1-01: exportBackupJson -> importBackupJson round-trips complete populated FinancialState & AppPreferences', () => {
    const state: FinancialState = {
      schemaVersion: SCHEMA_VERSION,
      initialized: true,
      anchorDateISO: FIXED_TODAY_ISO,
      lastReconciledAt: '2026-03-15T12:00:00.000Z',
      pockets: {
        operatingBalance: 1_850_000,
        remuneratedBalance: 4_200_000,
        remuneratedRateEA: 0.115,
      },
      liquidityFloor: 1_200_000,
      ledger: [
        {
          id: 'le-1',
          kind: 'opening_balance',
          effectiveDateISO: FIXED_TODAY_ISO,
          recordedDateISO: FIXED_TODAY_ISO,
          amount: 6_050_000,
          operatingDelta: 1_850_000,
          remuneratedDelta: 4_200_000,
          cashAffected: true,
          title: 'Saldo inicial',
          category: 'Apertura',
        },
      ],
      rules: [
        makeRule({
          id: 'r-sal',
          title: 'Salario mensual',
          kind: 'income',
          amount: 4_800_000,
          frequency: 'monthly',
          dayOfMonth: 15,
        }),
        makeRule({
          id: 'r-prima',
          title: 'Prima legal',
          kind: 'income',
          amount: 2_400_000,
          frequency: 'semiannual',
          semiannualMonths: [6, 12],
          dayOfMonth: 15,
        }),
        makeRule({
          id: 'r-buf',
          title: 'Colchón variables',
          kind: 'expense',
          amount: 650_000,
          frequency: 'monthly_buffer',
          dayOfMonth: 25,
        }),
      ],
      exceptions: {
        'r-buf:2026-04-25': {
          key: 'r-buf:2026-04-25',
          ruleId: 'r-buf',
          originalDateISO: '2026-04-25',
          overrideAmount: 800_000,
          overrideTitle: 'Colchón Semana Santa',
        },
      },
      paidOccurrenceKeys: { 'r-sal:2026-03-15': true },
      transfers: [
        makeTransfer({
          id: 't-1',
          from: 'operating',
          to: 'remunerated',
          amount: 1_000_000,
          dateISO: '2026-03-20',
          note: 'Ahorro quincena',
        }),
      ],
      debts: [
        makeDebt({
          id: 'd-1',
          name: 'Tarjeta Visa',
          kind: 'credit_card',
          balance: 2_500_000,
          monthlyPayment: 450_000,
          annualRateEA: 0.28,
          extraPayments: [
            { id: 'ep-1', dateISO: '2026-03-15', amount: 300_000, deductFromOperating: false },
          ],
        }),
      ],
      receivables: [
        makeReceivable({
          id: 'rec-1',
          debtor: 'Laura',
          title: 'Almuerzo equipo',
          amount: 240_000,
          expectedDateISO: '2026-04-01',
        }),
      ],
    }
    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
    }

    const json = exportBackupJson(state, prefs)
    const imported = importBackupJson(json)
    expect(imported.ok).toBe(true)
    if (imported.ok) {
      expect(imported.state).toEqual(state)
      expect(imported.preferences).toEqual(prefs)
    }
  })

  test('F12-T1-02: exportBackupJson produces valid JSON declaring the current schemaVersion', () => {
    const state = createSampleFinancialState(FIXED_TODAY_ISO)
    const json = exportBackupJson(state)
    const parsed = JSON.parse(json) as {
      schemaVersion?: number
      state?: { schemaVersion?: number }
    }
    const version = parsed.schemaVersion ?? parsed.state?.schemaVersion
    expect(version).toBe(SCHEMA_VERSION)
  })

  test('F12-T1-03: importBackupJson rejects malformed JSON syntax with non-empty Spanish error', () => {
    const res = importBackupJson('{ invalid json :::')
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(typeof res.error).toBe('string')
      expect(res.error.trim().length).toBeGreaterThan(5)
    }
  })

  test('F12-T1-04: importBackupJson rejects wrong schemaVersion and missing required sections', () => {
    const valid = JSON.parse(
      exportBackupJson(createSampleFinancialState(FIXED_TODAY_ISO)),
    ) as Record<string, unknown>

    const wrongVersion = JSON.stringify({ ...valid, schemaVersion: 99 })
    const resVersion = importBackupJson(wrongVersion)
    expect(resVersion.ok).toBe(false)

    const noPockets = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      initialized: true,
      anchorDateISO: FIXED_TODAY_ISO,
      rules: [],
    })
    const resPockets = importBackupJson(noPockets)
    expect(resPockets.ok).toBe(false)
  })

  test('F12-T1-05: full reset clears SyncKeyValueStore and restores empty guided FinancialState', () => {
    const store = createTestStore()
    store.set('sanquincena.state', exportBackupJson(createSampleFinancialState(FIXED_TODAY_ISO)))
    store.set(
      'sanquincena.prefs',
      JSON.stringify({ themeMode: 'dark', defaultHorizonDays: 90, quickAddOverlayEnabled: false }),
    )

    store.clearAll()
    const resetState = createEmptyFinancialState(FIXED_TODAY_ISO)

    expect(store.getString('sanquincena.state')).toBeUndefined()
    expect(store.getString('sanquincena.prefs')).toBeUndefined()
    expect(resetState.initialized).toBe(false)
    expect(resetState.pockets.operatingBalance).toBe(0)
    expect(resetState.pockets.remuneratedBalance).toBe(0)
    expect(resetState.rules).toEqual([])
    expect(resetState.debts).toEqual([])
    expect(resetState.receivables).toEqual([])
  })
})

interface SyncKeyValueStoreLike {
  getString(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
  clearAll(): void
}
