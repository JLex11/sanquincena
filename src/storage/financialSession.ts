import { syncVehicleGoals } from '../domain/vehicleGoalActions'
import type { SyncKeyValueStore } from './kv'
import {
  FINANCIAL_STATE_KEY,
  loadFinancialState,
  normalizeLoadedFinancialState,
  RECOVERY_STATE_KEY,
  saveFinancialState,
} from './repository'

interface WriteLock {
  tryAcquire(): boolean
  release(): void
}

export class FinancialWriteConflict extends Error {
  constructor() {
    super('No se completó el cambio. Revisa el saldo y el historial antes de volver a intentarlo.')
  }
}

export function financialWriteResult<T>(action: () => T): T | { ok: false; error: string } {
  try {
    return action()
  } catch (error) {
    if (error instanceof FinancialWriteConflict) return { ok: false, error: error.message }
    throw error
  }
}

/** The version is the exact document we decoded, never a later read on resume. */
export function createFinancialSession(base: SyncKeyValueStore, lock: WriteLock) {
  let version: string | undefined
  let loaded = false

  function write(next: string | undefined, apply: () => void) {
    if (!loaded || !lock.tryAcquire()) throw new FinancialWriteConflict()
    try {
      if (base.getString(FINANCIAL_STATE_KEY) !== version) throw new FinancialWriteConflict()
      apply()
      version = next
    } finally {
      lock.release()
    }
  }

  const store: SyncKeyValueStore = {
    getString: (key) => (key === FINANCIAL_STATE_KEY ? version : base.getString(key)),
    set(key, value) {
      if (key === FINANCIAL_STATE_KEY) write(value, () => base.set(key, value))
      else base.set(key, value)
    },
    remove(key) {
      if (key === FINANCIAL_STATE_KEY) write(undefined, () => base.remove(key))
      else base.remove(key)
    },
    clearAll: () => write(undefined, () => base.clearAll()),
  }

  function load(todayISO: string) {
    // Migrations and daily normalization can race another process at startup.
    // Defer these maintenance writes if busy. The next user write still has
    // to match the original version and persists the normalized state.
    version = base.getString(FINANCIAL_STATE_KEY)
    loaded = true
    try {
      const pending = new Map<string, string | undefined>()
      const staging: SyncKeyValueStore = {
        getString: (key) => (pending.has(key) ? pending.get(key) : store.getString(key)),
        set: (key, value) => pending.set(key, value),
        remove: (key) => pending.set(key, undefined),
        clearAll() {
          throw new Error('Unexpected reset during financial load')
        },
      }
      const state = loadFinancialState(staging, todayISO)
      const normalized = normalizeLoadedFinancialState(state, todayISO)
      const synced = syncVehicleGoals(normalized.state, todayISO)
      if (normalized.changed || synced !== normalized.state) {
        saveFinancialState(staging, synced)
      }
      if (pending.size) {
        try {
          write(staging.getString(FINANCIAL_STATE_KEY), () => {
            for (const [key, value] of pending) {
              if (value === undefined) base.remove(key)
              else base.set(key, value)
            }
          })
        } catch (error) {
          if (!(error instanceof FinancialWriteConflict)) throw error
          // Never replace an unreadable document without preserving recovery.
          if (pending.get(RECOVERY_STATE_KEY) !== undefined) loaded = false
        }
      }
      return synced
    } catch (error) {
      loaded = false
      throw error
    }
  }

  return { store, load, changed: () => !loaded || base.getString(FINANCIAL_STATE_KEY) !== version }
}
