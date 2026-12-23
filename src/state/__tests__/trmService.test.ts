import { describe, expect, test } from 'bun:test'
import { createMemoryStore } from '../../storage/kv'
import { saveTrmSnapshot } from '../../storage/trmRepository'
import { fetchLatestTrm, getCachedTrm } from '../trmService'

const TODAY = '2026-12-23'

interface MockFetchInit {
  signal?: { addEventListener: (event: string, listener: () => void) => void }
}

function mockResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function sfcResponse(valor: string, from = TODAY, to = TODAY, status = 200) {
  return mockResponse(
    [
      {
        valor,
        vigenciadesde: `${from}T00:00:00.000`,
        vigenciahasta: `${to}T00:00:00.000`,
      },
    ],
    status,
  )
}

describe('state/trmService', () => {
  test('returns fresh cache without calling network', async () => {
    const store = createMemoryStore()
    saveTrmSnapshot(store, {
      rate: 3472.7,
      validFromISO: TODAY,
      validToISO: TODAY,
      fetchedAtISO: TODAY,
      source: 'sfc',
    })
    let calls = 0
    const fetcher = (async () => {
      calls += 1
      return sfcResponse('3500')
    }) as unknown as typeof fetch

    expect(getCachedTrm(store)?.rate).toBe(3472.7)
    const result = await fetchLatestTrm(TODAY, { store, fetcher })
    expect(calls).toBe(0)
    expect(result).toEqual({
      snapshot: {
        rate: 3472.7,
        validFromISO: TODAY,
        validToISO: TODAY,
        fetchedAtISO: TODAY,
        source: 'sfc',
      },
      fromCache: true,
      stale: false,
    })
  })

  test('fetches and persists fresh TRM when cache is missing or force is true', async () => {
    const store = createMemoryStore()
    let calls = 0
    const fetcher = (async () => {
      calls += 1
      return sfcResponse(calls === 1 ? '3472.7' : '3480.5')
    }) as unknown as typeof fetch

    const first = await fetchLatestTrm(TODAY, { store, fetcher })
    expect(first.fromCache).toBe(false)
    expect(first.stale).toBe(false)
    expect(first.snapshot?.rate).toBe(3472.7)
    expect(getCachedTrm(store)?.rate).toBe(3472.7)

    const forced = await fetchLatestTrm(TODAY, { store, fetcher, force: true })
    expect(forced.fromCache).toBe(false)
    expect(forced.snapshot?.rate).toBe(3480.5)
    expect(calls).toBe(2)
  })

  test('falls back to stale cache without throwing on HTTP error, bad payload, or network failure', async () => {
    const store = createMemoryStore()
    const cached = {
      rate: 3450,
      validFromISO: '2026-12-20',
      validToISO: '2026-12-21',
      fetchedAtISO: '2026-12-20',
      source: 'sfc' as const,
    }
    saveTrmSnapshot(store, cached)

    const httpErr = await fetchLatestTrm(TODAY, {
      store,
      fetcher: (async () => mockResponse(null, 503)) as unknown as typeof fetch,
    })
    expect(httpErr).toMatchObject({
      snapshot: cached,
      fromCache: true,
      stale: true,
      error: 'HTTP 503',
    })

    const badPayload = await fetchLatestTrm(TODAY, {
      store,
      fetcher: (async () => mockResponse([], 200)) as unknown as typeof fetch,
    })
    expect(badPayload).toMatchObject({ snapshot: cached, fromCache: true, stale: true })

    const netErr = await fetchLatestTrm(TODAY, {
      store,
      fetcher: (async () => {
        throw new Error('offline')
      }) as unknown as typeof fetch,
    })
    expect(netErr).toMatchObject({ snapshot: cached, fromCache: true, stale: true })
  })

  test('aborts on timeout and returns stale result', async () => {
    const store = createMemoryStore()
    const fetcher = ((_url: string, init?: MockFetchInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })) as unknown as typeof fetch

    const result = await fetchLatestTrm(TODAY, { store, fetcher, timeoutMs: 25 })
    expect(result.snapshot).toBeNull()
    expect(result.fromCache).toBe(true)
    expect(result.stale).toBe(true)
    expect(result.error).toContain('Tiempo de espera')
  })
})
