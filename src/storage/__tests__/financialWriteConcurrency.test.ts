import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import {
  createFinancialSession,
  FinancialWriteConflict,
  financialWriteResult,
} from '../financialSession'
import { createMemoryStore } from '../kv'
import {
  FINANCIAL_STATE_KEY,
  loadFinancialState,
  RECOVERY_STATE_KEY,
  resetRepository,
  saveFinancialState,
} from '../repository'

function clients() {
  const today = '2026-12-28'
  const base = createMemoryStore()
  const initial = createEmptyFinancialState(today)
  initial.pockets[0]!.balance = 10_000
  saveFinancialState(base, initial)
  const lock = {
    busy: false,
    tryAcquire() {
      if (this.busy) return false
      this.busy = true
      return true
    },
    release() {
      expect(this.busy).toBe(true)
      this.busy = false
    },
  }
  return { today, base, lock, open: () => createFinancialSession(base, lock) }
}

test('stale clients cannot overwrite an income or reset the store, retry uses the new balance', () => {
  const { today, base, lock, open } = clients()
  const main = open()
  const overlay = open()
  const first = main.load(today)
  const second = overlay.load(today)
  first.pockets[0]!.balance += 1_000
  second.pockets[0]!.balance -= 500
  saveFinancialState(main.store, first)
  expect(overlay.changed()).toBe(true)
  expect(() => saveFinancialState(overlay.store, second)).toThrow(FinancialWriteConflict)
  expect(() => resetRepository(overlay.store, today)).toThrow(FinancialWriteConflict)
  expect(lock.busy).toBe(false)
  const retry = overlay.load(today)
  expect(retry.pockets[0]!.balance).toBe(11_000)
  retry.pockets[0]!.balance -= 500
  saveFinancialState(overlay.store, retry)
  expect(overlay.changed()).toBe(false)
  expect(main.changed()).toBe(true)
  expect(loadFinancialState(base, today).pockets[0]!.balance).toBe(10_500)
})

test('the version is checked inside the lock, including a write racing acquisition', () => {
  const { today, base, lock, open } = clients()
  const session = open()
  const old = session.load(today)
  const acquire = lock.tryAcquire.bind(lock)
  lock.tryAcquire = () => {
    saveFinancialState(base, { ...old, liquidityFloor: 500 })
    return acquire()
  }
  expect(() => saveFinancialState(session.store, old)).toThrow(FinancialWriteConflict)
  expect(loadFinancialState(base, today).liquidityFloor).toBe(500)
  expect(lock.busy).toBe(false)
})

test('a busy lock fails closed and storage errors release it without advancing the version', () => {
  const { today, base, lock, open } = clients()
  const session = open()
  const state = session.load(today)
  state.pockets[0]!.balance = 0
  lock.busy = true
  expect(() => saveFinancialState(session.store, state)).toThrow(FinancialWriteConflict)
  expect(lock.busy).toBe(true)
  lock.release()
  const set = base.set
  base.set = () => {
    throw new Error('disk full')
  }
  expect(() => saveFinancialState(session.store, state)).toThrow('disk full')
  expect(lock.busy).toBe(false)
  expect(session.changed()).toBe(false)
  base.set = set
  saveFinancialState(session.store, state)
  expect(loadFinancialState(base, today).pockets[0]!.balance).toBe(0)
})

test('reset invalidates other sessions and a busy migration preserves its source', () => {
  const { today, base, lock, open } = clients()
  const legacy = JSON.stringify({
    ...createEmptyFinancialState(today),
    schemaVersion: 3,
    goals: undefined,
  })
  base.set(FINANCIAL_STATE_KEY, legacy)
  lock.busy = true
  const session = open()
  const state = session.load(today)
  expect(state.goals).toEqual([])
  expect(base.getString(FINANCIAL_STATE_KEY)).toBe(legacy)
  lock.release()
  const main = open()
  main.load(today)
  expect(base.getString(FINANCIAL_STATE_KEY)).not.toBe(legacy)
  resetRepository(main.store, today)
  expect(() => saveFinancialState(session.store, state)).toThrow(FinancialWriteConflict)
  expect(base.getString(FINANCIAL_STATE_KEY)).toBeUndefined()
})

test('recovery must be preserved before a damaged document can be replaced', () => {
  const { today, base, lock, open } = clients()
  const session = open()
  const raw = '{"schemaVersion":4,'
  base.set(FINANCIAL_STATE_KEY, raw)
  lock.busy = true
  const fallback = session.load(today)
  lock.release()
  const result = financialWriteResult(() => saveFinancialState(session.store, fallback))
  expect(result?.ok).toBe(false)
  expect(result?.error).toContain('historial')
  expect(base.getString(FINANCIAL_STATE_KEY)).toBe(raw)
  expect(session.changed()).toBe(true)
  session.load(today)
  expect(base.getString(RECOVERY_STATE_KEY)).toBe(raw)
  expect(session.changed()).toBe(false)
  expect(() =>
    financialWriteResult(() => {
      throw new Error('disk full')
    }),
  ).toThrow('disk full')
})

test('repository snapshots alone do not serialize read-modify-write across clients', () => {
  const today = '2026-12-28'
  const store = createMemoryStore()
  const initial = createEmptyFinancialState(today)
  initial.pockets[0]!.balance = 10_000
  saveFinancialState(store, initial)

  // Two clients read the same snapshot; neither sees the other's later write.
  const first = loadFinancialState(store, today)
  const second = loadFinancialState(store, today)
  first.pockets[0]!.balance += 1_000
  second.pockets[0]!.balance -= 500
  saveFinancialState(store, first)
  saveFinancialState(store, second)

  // This characterizes the non-transactional repository API, not Android
  // process scheduling; both writes surviving would require coordination.
  expect(loadFinancialState(store, today).pockets[0]!.balance).toBe(9_500)
})
