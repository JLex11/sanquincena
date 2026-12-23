import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../domain/backup'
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

const TODAY = '2026-03-15'

/** v3 fixture: the sample state plus a user-created pocket and a ledger entry for it. */
function createV3Fixture(): ReturnType<typeof createSampleFinancialState> {
  const sample = createSampleFinancialState(TODAY)
  sample.pockets.push({
    id: 'pk-1',
    name: 'Viaje',
    balance: 500_000,
    rateEA: 0,
    createdAtISO: TODAY,
  })
  sample.ledger = [
    ...(sample.ledger ?? []),
    {
      id: 'le-pk-1',
      kind: 'balance_adjustment',
      effectiveDateISO: TODAY,
      recordedDateISO: TODAY,
      amount: 500_000,
      pocketDeltas: { 'pk-1': 500_000 },
      cashAffected: true,
      title: 'Ajuste viaje',
      category: 'Ajustes',
    },
  ]
  return sample
}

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

  test('loadFinancialState returns uninitialized empty state on empty store and round-trips a v3 fixture', () => {
    const store = createMemoryStore()
    const initial = loadFinancialState(store, TODAY)
    expect(initial.initialized).toBe(false)
    expect(initial.anchorDateISO).toBe(TODAY)

    const sample = createV3Fixture()
    saveFinancialState(store, sample)
    const reloaded = loadFinancialState(store, TODAY)
    expect(reloaded).toEqual(sample)
    expect(reloaded.pockets.map((pocket) => pocket.id)).toEqual([
      'operating',
      'remunerated',
      'pk-1',
    ])
    expect(reloaded.ledger?.find((entry) => entry.id === 'le-pk-1')?.pocketDeltas).toEqual({
      'pk-1': 500_000,
    })
  })

  test('loadFinancialState drops v1 and v2 documents and removes saved data and recovery', () => {
    for (const version of [1, 2]) {
      for (const document of [
        { ...createV3Fixture(), schemaVersion: version },
        { schemaVersion: version, state: { ...createV3Fixture(), schemaVersion: version } },
      ]) {
        const store = createMemoryStore({
          [FINANCIAL_STATE_KEY]: JSON.stringify(document),
          [RECOVERY_STATE_KEY]: '{"stale":true}',
        })

        const loaded = loadFinancialState(store, TODAY)
        expect(loaded).toEqual(createEmptyFinancialState(TODAY))
        expect(loaded.initialized).toBe(false)
        expect(store.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
        expect(store.getString(RECOVERY_STATE_KEY)).toBeUndefined()
      }
    }
  })

  test('loadFinancialState preserves future schemaVersion in recovery without deleting stored data', () => {
    const raw = JSON.stringify({ schemaVersion: 99, initialized: true })
    const store = createMemoryStore({
      [FINANCIAL_STATE_KEY]: raw,
    })

    const future = loadFinancialState(store, TODAY)
    expect(future.schemaVersion).toBe(SCHEMA_VERSION)
    expect(future.initialized).toBe(false)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)

    // Subsequent future-version launch must not overwrite the original recovery copy.
    const newerRaw = JSON.stringify({ schemaVersion: 100, initialized: true })
    store.set(FINANCIAL_STATE_KEY, newerRaw)
    loadFinancialState(store, TODAY)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(newerRaw)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
  })

  test('loadFinancialState falls back safely on corrupt JSON', () => {
    const store = createMemoryStore({
      [FINANCIAL_STATE_KEY]: '{not json',
    })
    expect(loadFinancialState(store, TODAY).initialized).toBe(false)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe('{not json')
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
    old.pockets = old.pockets.map((pocket) =>
      pocket.id === 'remunerated' ? { ...pocket, balance: 1_000_000, rateEA: 10 } : pocket,
    )
    const raw = JSON.stringify(old)
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })

    const loaded = loadFinancialState(store, TODAY)
    expect(loaded.initialized).toBe(false)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
  })

  test('refuses to overwrite valid data with nonfinite or unsafe numeric values', () => {
    const store = createMemoryStore()
    const original = createSampleFinancialState(TODAY)
    saveFinancialState(store, original)
    const raw = store.getString(FINANCIAL_STATE_KEY)
    for (const amount of [Number.POSITIVE_INFINITY, Number.NaN, 1e100]) {
      const invalid = {
        ...original,
        pockets: original.pockets.map((pocket) =>
          pocket.id === 'remunerated' ? { ...pocket, balance: amount } : pocket,
        ),
      }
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
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
      liveActivitiesEnabled: false,
    }
    savePreferences(store, prefs)
    expect(loadPreferences(store)).toEqual(prefs)

    savePreferences(store, {
      themeMode: 'auto',
      defaultHorizonDays: 365,
      quickAddOverlayEnabled: true,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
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

  test('migrates a stored v3 document to v4 and persists it', () => {
    const store = createMemoryStore()
    const state = createSampleFinancialState(TODAY)
    const { goals: _goals, ...withoutGoals } = state
    const legacy = JSON.stringify({ ...withoutGoals, schemaVersion: 3 })
    store.set(FINANCIAL_STATE_KEY, legacy)

    const loaded = loadFinancialState(store, TODAY)
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION)
    expect(loaded.goals).toEqual([])
    expect(loaded.initialized).toBe(true)

    const persisted = JSON.parse(store.getString(FINANCIAL_STATE_KEY) ?? '{}') as {
      schemaVersion?: number
    }
    expect(persisted.schemaVersion).toBe(SCHEMA_VERSION)
  })

  test('resetRepository clears all KV keys and returns fresh empty state', () => {
    const store = createMemoryStore()
    saveFinancialState(store, createSampleFinancialState('2026-03-15'))
    savePreferences(store, {
      themeMode: 'dark',
      defaultHorizonDays: 90,
      quickAddOverlayEnabled: false,
      experience: 'simple',
      experienceChosen: true,
      onboardingDismissed: false,
      remindersEnabled: false,
      hideAmountsInNotifications: false,
    })
    saveProfileName(store, 'Alex')

    const reset = resetRepository(store, '2026-03-15')
    expect(store.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
    expect(store.getString(PREFERENCES_KEY)).toBeUndefined()
    expect(store.getString(PROFILE_NAME_KEY)).toBeUndefined()
    expect(loadProfileName(store)).toBe('')
    expect(reset.initialized).toBe(false)
    expect(reset.pockets.find((pocket) => pocket.id === 'operating')?.balance).toBe(0)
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
