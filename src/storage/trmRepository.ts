import { TRM_MAX_RATE, TRM_MIN_RATE, type TrmSnapshot } from '../domain/trm'
import { isRecord, isValidISODate } from '../domain/validation'
import type { SyncKeyValueStore } from './kv'

export const TRM_MMKV_ID = 'sanquincena.trm'
export const TRM_KEY = 'sanquincena:trm'

function isValidSnapshot(value: unknown): value is TrmSnapshot {
  if (!isRecord(value)) return false
  if (value.source !== 'sfc') return false
  if (
    typeof value.rate !== 'number' ||
    !Number.isFinite(value.rate) ||
    value.rate < TRM_MIN_RATE ||
    value.rate > TRM_MAX_RATE
  ) {
    return false
  }
  if (!isValidISODate(value.validFromISO)) return false
  if (!isValidISODate(value.validToISO)) return false
  if (!isValidISODate(value.fetchedAtISO)) return false
  if (value.validToISO < value.validFromISO) return false
  return true
}

export function loadTrmSnapshot(store: SyncKeyValueStore): TrmSnapshot | null {
  try {
    const raw = store.getString(TRM_KEY)
    if (raw === undefined || raw.trim() === '') return null
    const parsed: unknown = JSON.parse(raw)
    return isValidSnapshot(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function saveTrmSnapshot(store: SyncKeyValueStore, snapshot: TrmSnapshot): void {
  if (!isValidSnapshot(snapshot)) return
  try {
    store.set(TRM_KEY, JSON.stringify(snapshot))
  } catch {
    // TRM caching is best-effort and must never crash user flows.
  }
}

export function clearTrmSnapshot(store: SyncKeyValueStore): void {
  try {
    store.remove(TRM_KEY)
  } catch {
    // Best-effort cleanup.
  }
}
