import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { createMemoryStore } from '../kv'
import { loadFinancialState, saveFinancialState } from '../repository'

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
