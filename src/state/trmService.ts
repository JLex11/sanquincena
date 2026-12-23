import { isTrmFresh, parseSfcTrmPayload, TRM_SFC_ENDPOINT, type TrmSnapshot } from '../domain/trm'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { loadTrmSnapshot, saveTrmSnapshot, TRM_MMKV_ID } from '../storage/trmRepository'

export interface TrmFetchResult {
  snapshot: TrmSnapshot | null
  fromCache: boolean
  stale: boolean
  error?: string
}

export interface FetchTrmOptions {
  force?: boolean
  fetcher?: typeof fetch
  timeoutMs?: number
  store?: SyncKeyValueStore
}

const DEFAULT_TIMEOUT_MS = 4000

let defaultStore: SyncKeyValueStore | undefined
let inFlight: Promise<TrmFetchResult> | null = null

function resolveStore(override?: SyncKeyValueStore): SyncKeyValueStore {
  if (override !== undefined) return override
  defaultStore ??= createMMKVStore(TRM_MMKV_ID)
  return defaultStore
}

export function getCachedTrm(store?: SyncKeyValueStore): TrmSnapshot | null {
  try {
    return loadTrmSnapshot(resolveStore(store))
  } catch {
    return null
  }
}

export function fetchLatestTrm(
  todayISO: string,
  options?: FetchTrmOptions,
): Promise<TrmFetchResult> {
  const store = resolveStore(options?.store)
  const cached = getCachedTrm(store)
  const force = options?.force === true

  if (!force && isTrmFresh(cached, todayISO)) {
    return Promise.resolve({ snapshot: cached, fromCache: true, stale: false })
  }

  // Share an active request across concurrent callers using the default store/fetcher.
  const canShare = options?.store === undefined && options?.fetcher === undefined
  if (canShare && inFlight !== null) {
    return inFlight
  }

  const run = async (): Promise<TrmFetchResult> => {
    const fetcher = options?.fetcher ?? fetch
    const timeoutMs =
      typeof options?.timeoutMs === 'number' &&
      Number.isFinite(options.timeoutMs) &&
      options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetcher(TRM_SFC_ENDPOINT, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (!response.ok) {
        return {
          snapshot: cached,
          fromCache: true,
          stale: true,
          error: `HTTP ${response.status}`,
        }
      }
      const payload: unknown = await response.json()
      const parsed = parseSfcTrmPayload(payload, todayISO)
      if (parsed === null) {
        return {
          snapshot: cached,
          fromCache: true,
          stale: true,
          error: 'Respuesta inválida de la SFC.',
        }
      }
      saveTrmSnapshot(store, parsed)
      return { snapshot: parsed, fromCache: false, stale: false }
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Tiempo de espera agotado al consultar la TRM.'
          : 'No se pudo consultar la TRM oficial.'
      return {
        snapshot: cached,
        fromCache: true,
        stale: true,
        error: message,
      }
    } finally {
      clearTimeout(timer)
    }
  }

  const promise = run()
  if (canShare) {
    inFlight = promise.finally(() => {
      inFlight = null
    })
    return inFlight
  }
  return promise
}
