import { describe, expect, test } from 'bun:test'
import {
  createEmptyFinancialState,
  createSampleFinancialState,
  parseStoredFinancialState,
} from '../../domain/backup'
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

  test('falls back to recovery for corrupt JSON and malformed v3 documents', () => {
    for (const raw of [
      '{not json',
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
      JSON.stringify({ ...createSampleFinancialState(TODAY), pockets: [] }),
    ]) {
      const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })
      const loaded = loadFinancialState(store, TODAY)
      expect(loaded.initialized).toBe(false)
      expect(store.getString(RECOVERY_STATE_KEY)).toBe(raw)
    }
  })

  test('rejects a v2 document in the fast path and drops it without recovery', () => {
    const sample = createSampleFinancialState(TODAY)
    for (const version of [1, 2]) {
      for (const document of [
        { ...sample, schemaVersion: version },
        { schemaVersion: version, state: { ...sample, schemaVersion: version } },
      ]) {
        const raw = JSON.stringify(document)
        const store = createMemoryStore({
          [FINANCIAL_STATE_KEY]: raw,
          [RECOVERY_STATE_KEY]: '{"stale":true}',
        })

        expect(parseStoredFinancialState(raw)).toBeUndefined()
        expect(loadFinancialState(store, TODAY)).toEqual(createEmptyFinancialState(TODAY))
        expect(store.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
        expect(store.getString(RECOVERY_STATE_KEY)).toBeUndefined()
      }
    }
  })

  test('keeps the strict path for a wrapped backup envelope', () => {
    const sample = createSampleFinancialState(TODAY)
    const raw = JSON.stringify({ schemaVersion: SCHEMA_VERSION, state: sample })
    const store = createMemoryStore({ [FINANCIAL_STATE_KEY]: raw })
    expect(parseStoredFinancialState(raw)).toBeUndefined()
    expect(loadFinancialState(store, TODAY)).toEqual(sample)
    expect(store.getString(FINANCIAL_STATE_KEY)).toBe(raw)
  })

  test('preserves the raw document when accrued yield overflows', () => {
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

  test('saving and reloading a large document with per-pocket deltas stays consistent', () => {
    const sample = createSampleFinancialState(TODAY)
    sample.cashAccruedThroughISO = TODAY
    sample.pockets.push({
      id: 'pk-1',
      name: 'Viaje',
      balance: 0,
      rateEA: 0,
      createdAtISO: TODAY,
    })
    const pocketIds = ['operating', 'remunerated', 'pk-1'] as const
    sample.ledger = Array.from({ length: 400 }, (_, index) => {
      const dateISO = `2025-${String((index % 12) + 1).padStart(2, '0')}-15`
      const pocketId = pocketIds[index % pocketIds.length]!
      return {
        id: `le-${index}`,
        kind: 'rule_payment' as const,
        effectiveDateISO: dateISO,
        recordedDateISO: dateISO,
        amount: -10_000,
        pocketDeltas: { [pocketId]: -10_000 },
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
