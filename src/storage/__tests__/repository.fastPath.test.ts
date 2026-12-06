import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState, parseStoredFinancialState } from '../../domain/backup'
import { SCHEMA_VERSION } from '../../domain/types'
import { createMemoryStore, type SyncKeyValueStore } from '../kv'
import {
  FINANCIAL_STATE_KEY,
  loadFinancialState,
  normalizeLoadedFinancialState,
  RECOVERY_STATE_KEY,
  saveFinancialState,
} from '../repository'

const TODAY = '2026-03-15'

function countingStore(initial?: Record<string, string>): {
  store: SyncKeyValueStore
  sets: () => number
} {
  const inner = createMemoryStore(initial)
  let sets = 0
  return {
    store: {
      getString: (key) => inner.getString(key),
      set: (key, value) => {
        sets += 1
        inner.set(key, value)
      },
      remove: (key) => inner.remove(key),
      clearAll: () => inner.clearAll(),
    },
    sets: () => sets,
  }
}

describe('storage/repository fast path', () => {
  test('loads a current local document without rebuilding or rewriting it', () => {
    const sample = createSampleFinancialState(TODAY)
    sample.cashAccruedThroughISO = TODAY
    const raw = JSON.stringify(sample)
    const { store, sets } = countingStore({ [FINANCIAL_STATE_KEY]: raw })

    const loaded = loadFinancialState(store, TODAY)
    expect(loaded).toEqual(sample)
    expect(sets()).toBe(0)
    expect(store.getString(RECOVERY_STATE_KEY)).toBeUndefined()
  })

  test('accepts the document as-is and preserves unknown extra metadata', () => {
    const sample = createSampleFinancialState(TODAY)
    const raw = JSON.stringify({ ...sample, futureMetadata: { note: 'keep me' } })
    const parsed = parseStoredFinancialState(raw)
    expect(parsed).toBeDefined()
    expect((parsed as typeof sample & { futureMetadata: unknown }).futureMetadata).toEqual({
      note: 'keep me',
    })
  })

  test('falls back to recovery for corrupt JSON, wrong schema versions and partial documents', () => {
    for (const raw of [
      '{not json',
      JSON.stringify({ schemaVersion: 99, initialized: true }),
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, initialized: true }),
      JSON.stringify({
        ...createSampleFinancialState(TODAY),
        rules: [{ id: 'broken' }],
      }),
      JSON.stringify({
        ...createSampleFinancialState(TODAY),
        ledger: 'not-an-array',
      }),
      JSON.stringify({ ...createSampleFinancialState(TODAY), exceptions: null }),
    ]) {
      const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })
      const loaded = loadFinancialState(store, TODAY)
      expect(loaded.initialized).toBe(false)
      expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
    }
  })

  test('keeps the strict path for legacy v1 and v2 documents without a ledger', () => {
    const sample = createSampleFinancialState(TODAY)
    const { ledger: _ledger, ...withoutLedger } = sample
    for (const document of [
      { schemaVersion: 1, state: { ...withoutLedger, schemaVersion: 1 } },
      { ...withoutLedger, schemaVersion: SCHEMA_VERSION },
    ]) {
      const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: JSON.stringify(document) })
      const loaded = loadFinancialState(store, TODAY)
      expect(loaded.schemaVersion).toBe(SCHEMA_VERSION)
      expect(loaded.ledger?.length).toBeGreaterThan(0)
      const saved = JSON.parse(store.getString(FINANCIAL_STATE_KEY)!) as {
        schemaVersion: number
        ledger?: unknown[]
      }
      expect(saved.schemaVersion).toBe(SCHEMA_VERSION)
      expect(saved.ledger?.length).toBeGreaterThan(0)
    }
  })

  test('keeps the strict path for a wrapped backup envelope', () => {
    const sample = createSampleFinancialState(TODAY)
    const raw = JSON.stringify({ schemaVersion: SCHEMA_VERSION, state: sample })
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })
    expect(loadFinancialState(store, TODAY)).toEqual(sample)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
  })

  test('preserves the raw document when accrued yield overflows', () => {
    const old = createSampleFinancialState('0001-01-01')
    old.pockets.remuneratedBalance = 1_000_000
    old.pockets.remuneratedRateEA = 10
    const raw = JSON.stringify(old)
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })

    const loaded = loadFinancialState(store, TODAY)
    expect(loaded.initialized).toBe(false)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
    expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
  })

  test('normalization reports whether the caller must persist, and keeps identity when unchanged', () => {
    const sample = createSampleFinancialState(TODAY)
    sample.cashAccruedThroughISO = TODAY
    const untouched = normalizeLoadedFinancialState(sample, TODAY)
    expect(untouched.changed).toBe(false)
    expect(untouched.state).toBe(sample)

    const withoutAccrual = createSampleFinancialState('2026-03-01')
    const accrued = normalizeLoadedFinancialState(withoutAccrual, TODAY)
    expect(accrued.changed).toBe(true)
    expect(accrued.state).not.toBe(withoutAccrual)
    expect(accrued.state.cashAccruedThroughISO).toBe(TODAY)

    const inactive = createSampleFinancialState(TODAY)
    inactive.cashAccruedThroughISO = TODAY
    inactive.rules[0]!.active = false
    const included = normalizeLoadedFinancialState(inactive, TODAY)
    expect(included.changed).toBe(true)
    expect(included.state.rules[0]!.active).toBe(true)
  })

  test('saving and reloading a large document stays consistent', () => {
    const sample = createSampleFinancialState(TODAY)
    sample.cashAccruedThroughISO = TODAY
    sample.ledger = Array.from({ length: 400 }, (_, index) => {
      const dateISO = `2025-${String((index % 12) + 1).padStart(2, '0')}-15`
      return {
        id: `le-${index}`,
        kind: 'rule_payment' as const,
        effectiveDateISO: dateISO,
        recordedDateISO: dateISO,
        amount: -10_000,
        operatingDelta: -10_000,
        remuneratedDelta: 0,
        cashAffected: true,
        title: `Pago ${index}`,
        category: 'Hogar',
      }
    })
    const store = createMemoryStore()
    saveFinancialState(store, sample)
    expect(loadFinancialState(store, TODAY)).toEqual(sample)
  })
})
