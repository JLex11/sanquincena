import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState } from '../../domain/backup'
import { type AppPreferences, SCHEMA_VERSION } from '../../domain/types'
import { createMemoryStore } from '../kv'
import {
  DEFAULT_PREFERENCES,
  FINANCIAL_STATE_KEY,
  loadFinancialState,
  loadPreferences,
  loadProfileName,
  PREFERENCES_KEY,
  PROFILE_NAME_KEY,
  RECOVERY_STATE_KEY,
  resetRepository,
  saveFinancialState,
  savePreferences,
  saveProfileName,
} from '../repository'

describe('storage/kv & repository', () => {
  test('createMemoryStore supports getString, set, remove, and clearAll', () => {
    const store = createMemoryStore()
    expect(store.getString('missing')).toBeUndefined()

    store.set('a', '1')
    store.set('b', '2')
    expect(store.getString('a')).toBe('1')

    store.remove('a')
    expect(store.getString('a')).toBeUndefined()
    expect(store.getString('b')).toBe('2')

    store.clearAll()
    expect(store.getString('b')).toBeUndefined()
  })

  test('loadFinancialState returns uninitialized empty state on empty store and round-trips populated state', () => {
    const store = createMemoryStore()
    const initial = loadFinancialState(store, '2026-03-15')
    expect(initial.initialized).toBe(false)
    expect(initial.anchorDateISO).toBe('2026-03-15')

    const sample = createSampleFinancialState('2026-03-15')
    saveFinancialState(store, sample)
    const reloaded = loadFinancialState(store, '2026-03-15')
    expect(reloaded).toEqual(sample)
  })

  test('loadFinancialState upgrades a v1 document and persists the v2 ledger', () => {
    const sample = createSampleFinancialState('2026-03-15')
    const { ledger: _ledger, ...withoutLedger } = sample
    const legacy = { ...withoutLedger, schemaVersion: 1 }
    const store = createMemoryStore({
      [FINANCIAL_STATE_KEY]: JSON.stringify({ schemaVersion: 1, state: legacy }),
    })

    const loaded = loadFinancialState(store, '2026-03-15')
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION)
    expect(loaded.ledger?.length).toBeGreaterThan(0)

    const saved = JSON.parse(store.getString(FINANCIAL_STATE_KEY)!) as {
      schemaVersion: number
      ledger?: unknown[]
    }
    expect(saved.schemaVersion).toBe(SCHEMA_VERSION)
    expect(saved.ledger?.length).toBeGreaterThan(0)
  })

  test('loadFinancialState falls back safely on corrupt JSON or wrong schemaVersion', () => {
    const store = createMemoryStore({
      [FINANCIAL_STATE_KEY]: '{not json',
    })
    expect(loadFinancialState(store, '2026-03-15').initialized).toBe(false)

    store.set(FINANCIAL_STATE_KEY, JSON.stringify({ schemaVersion: 99, initialized: true }))
    const wrongVer = loadFinancialState(store, '2026-03-15')
    expect(wrongVer.schemaVersion).toBe(SCHEMA_VERSION)
    expect(wrongVer.initialized).toBe(false)
  })

  test('preserves unreadable financial data when a new state is subsequently saved', () => {
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: '{unreadable' })
    const fallback = loadFinancialState(store, '2026-03-15')
    saveFinancialState(store, fallback)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe('{unreadable')
    expect(loadFinancialState(store, '2026-03-15')).toEqual(fallback)
  })

  test('preserves the stored document if accrued yield cannot be represented safely', () => {
    const old = createSampleFinancialState('0001-01-01')
    old.pockets.remuneratedBalance = 1_000_000
    old.pockets.remuneratedRateEA = 10
    const raw = JSON.stringify(old)
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })

    const loaded = loadFinancialState(store, '2026-03-15')
    expect(loaded.initialized).toBe(false)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
  })

  test('refuses to overwrite valid data with nonfinite or unsafe numeric values', () => {
    const store = createMemoryStore()
    const original = createSampleFinancialState('2026-03-15')
    saveFinancialState(store, original)
    const raw = store.getString(FINANCIAL_STATE_KEY)
    for (const amount of [Number.POSITIVE_INFINITY, Number.NaN, 1e100]) {
      const invalid = { ...original, pockets: { ...original.pockets, remuneratedBalance: amount } }
      expect(() => saveFinancialState(store, invalid)).toThrow()
      expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
    }
  })

  test('preferences load defaults, round-trip valid modes/horizons, and sanitize invalid payloads', () => {
    const store = createMemoryStore()
    expect(loadPreferences(store)).toEqual(DEFAULT_PREFERENCES)

    const prefs: AppPreferences = {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
    }
    savePreferences(store, prefs)
    expect(loadPreferences(store)).toEqual(prefs)

    savePreferences(store, {
      themeMode: 'auto',
      defaultHorizonDays: 365,
      quickAddOverlayEnabled: true,
    })
    expect(loadPreferences(store).quickAddOverlayEnabled).toBe(true)

    store.set(
      PREFERENCES_KEY,
      JSON.stringify({
        themeMode: 'dark',
        defaultHorizonDays: 90,
        quickAddOverlayEnabled: 'yes',
      }),
    )
    expect(loadPreferences(store).quickAddOverlayEnabled).toBe(false)

    store.set(PREFERENCES_KEY, JSON.stringify({ themeMode: 'neon', defaultHorizonDays: 180 }))
    expect(loadPreferences(store)).toEqual(DEFAULT_PREFERENCES)

    store.set(PREFERENCES_KEY, '{corrupt')
    expect(loadPreferences(store)).toEqual(DEFAULT_PREFERENCES)
  })

  test('resetRepository clears all KV keys and returns fresh empty state', () => {
    const store = createMemoryStore()
    saveFinancialState(store, createSampleFinancialState('2026-03-15'))
    savePreferences(store, {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
    })
    saveProfileName(store, 'Alex')

    const reset = resetRepository(store, '2026-03-15')
    expect(store.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
    expect(store.getString(PREFERENCES_KEY)).toBeUndefined()
    expect(store.getString(PROFILE_NAME_KEY)).toBeUndefined()
    expect(loadProfileName(store)).toBe('')
    expect(reset.initialized).toBe(false)
    expect(reset.pockets.operatingBalance).toBe(0)
  })

  test('profileName loads empty default, trims/truncates on save, and removes when blank', () => {
    const store = createMemoryStore()
    expect(loadProfileName(store)).toBe('')

    expect(saveProfileName(store, '  María López  ')).toBe('María López')
    expect(loadProfileName(store)).toBe('María López')

    expect(saveProfileName(store, '   ')).toBe('')
    expect(store.getString(PROFILE_NAME_KEY)).toBeUndefined()
  })
})
