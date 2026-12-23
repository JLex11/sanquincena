import { describe, expect, test } from 'bun:test'
import type { TrmSnapshot } from '../../domain/trm'
import { createMemoryStore } from '../kv'
import { clearTrmSnapshot, loadTrmSnapshot, saveTrmSnapshot, TRM_KEY } from '../trmRepository'

const SAMPLE: TrmSnapshot = {
  rate: 3472.7,
  validFromISO: '2026-12-23',
  validToISO: '2026-12-23',
  fetchedAtISO: '2026-12-23',
  source: 'sfc',
}

describe('storage/trmRepository', () => {
  test('round-trips and clears a valid TRM snapshot', () => {
    const store = createMemoryStore()
    expect(loadTrmSnapshot(store)).toBeNull()

    saveTrmSnapshot(store, SAMPLE)
    expect(loadTrmSnapshot(store)).toEqual(SAMPLE)

    clearTrmSnapshot(store)
    expect(loadTrmSnapshot(store)).toBeNull()
  })

  test('returns null for corrupt JSON or invalid calendar dates', () => {
    expect(loadTrmSnapshot(createMemoryStore({ [TRM_KEY]: '{bad' }))).toBeNull()
    expect(
      loadTrmSnapshot(
        createMemoryStore({
          [TRM_KEY]: JSON.stringify({ ...SAMPLE, validFromISO: '2026-02-31' }),
        }),
      ),
    ).toBeNull()
    expect(
      loadTrmSnapshot(
        createMemoryStore({
          [TRM_KEY]: JSON.stringify({ ...SAMPLE, rate: 50 }),
        }),
      ),
    ).toBeNull()
    expect(
      loadTrmSnapshot(
        createMemoryStore({
          [TRM_KEY]: JSON.stringify({ ...SAMPLE, source: 'manual' }),
        }),
      ),
    ).toBeNull()
  })
})
