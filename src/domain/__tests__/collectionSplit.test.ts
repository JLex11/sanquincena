import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { isCompleteSplit, suggestSplit } from '../collectionSplit'
import {
  deleteReceivableFromState,
  receivableRemainingAmount,
  recordCollectionSplit,
  reverseReceivableCollectionInState,
  setReceivableCollected,
  wasCollectionReversed,
} from '../receivable'
import { reconcileRealBalanceToday } from '../reconciliation'
import type { Receivable } from '../types'

const dateISO = '2026-12-15'
const recordId = 'split:test'
function debt(id: string, amount: number, expectedDateISO = dateISO): Receivable {
  return {
    id,
    debtor: 'Danilo',
    title: id,
    amount,
    expectedDateISO,
    collected: false,
    includedInProjection: true,
  }
}
const rows = [debt('a', 250_000, '2026-12-10'), debt('b', 170_000)]
const state = { ...createEmptyFinancialState(dateISO), initialized: true, receivables: rows }
const a = { receivableId: 'a', amount: 250_000 }
const b = { receivableId: 'b', amount: 170_000 }
const input = { dateISO, affectsCash: true, amount: 420_000, allocations: [a, b] }

test('chooses a single match, full balance, unique subset or oldest first', () => {
  expect(suggestSplit(rows, 170_000)?.allocations).toEqual([b])
  expect(suggestSplit(rows, 420_000)?.allocations).toEqual([a, b])
  expect(suggestSplit([...rows, debt('c', 90_000)], 420_000)?.allocations).toEqual([a, b])
  expect(suggestSplit([...rows].reverse(), 300_000)?.allocations).toEqual([
    a,
    { ...b, amount: 50_000 },
  ])
})
test('leaves ambiguous debts unassigned', () => {
  const repeated = [...rows, debt('c', 170_000)]
  expect(suggestSplit(repeated, 170_000)).toBeUndefined()
  expect(suggestSplit(repeated, 420_000)).toBeUndefined()
})
test('a single transfer settles both debts, with one balance change and one ledger entry', () => {
  const result = recordCollectionSplit(state, input, recordId)
  expect(result).toMatchObject({ ok: true, settled: true, remainingAfter: 0 })
  expect(result.state.receivables.map(receivableRemainingAmount)).toEqual([0, 0])
  expect(result.state.pockets[0]?.balance).toBe(420_000)
  expect(result.state.ledger).toHaveLength(1)
  expect(result.state.ledger?.[0]).toMatchObject({
    kind: 'receivable_collection',
    sourceRecordId: recordId,
    sourceId: 'a',
    amount: 420_000,
  })
  expect(deleteReceivableFromState(result.state, 'b')).toBe(result.state)
  expect(setReceivableCollected(result.state, 'a', false, true)).toBe(result.state)
  expect(recordCollectionSplit(result.state, input, 'split:other').state).toBe(result.state)
})
test('requires explicit extra income and reverses the entire receipt from either debt after a backup', () => {
  const amount = 450_000
  const suggested = suggestSplit(rows, amount)
  expect(suggested).toEqual({ allocations: [a, b] })
  expect(isCompleteSplit(rows, amount, suggested)).toBe(false)
  const result = recordCollectionSplit(state, { ...input, amount, extraIncome: 30_000 }, recordId)
  expect(result.ok).toBe(true)
  expect(result.state.ledger?.[0]?.title).toContain('Ingreso extra')
  const restored = importBackupJson(exportBackupJson(result.state))
  if (!restored.ok) throw new Error(restored.error)
  expect(restored.state.pockets[0]?.balance).toBe(amount)
  const undone = reverseReceivableCollectionInState(restored.state, 'b', recordId)
  if (!undone.ok) throw new Error(undone.error)
  expect(undone.reversed.amount).toBe(amount)
  expect(wasCollectionReversed(restored.state.receivables, 'a', recordId)).toBe(false)
  expect(wasCollectionReversed(undone.state.receivables, 'a', recordId)).toBe(true)
  expect(undone.state.receivables.map(receivableRemainingAmount)).toEqual([250_000, 170_000])
  expect(undone.state.pockets[0]?.balance).toBe(0)
  expect(undone.state.ledger).toHaveLength(2)
  expect(reverseReceivableCollectionInState(undone.state, 'a', recordId).ok).toBe(false)
})
test('retains partial balances, prevents duplicate ids and respects reconciliation', () => {
  const partial = { ...input, amount: 300_000, allocations: [a, { ...b, amount: 50_000 }] }
  const result = recordCollectionSplit(state, partial, recordId)
  expect(result).toMatchObject({ ok: true, settled: false, remainingAfter: 120_000 })
  expect(suggestSplit(result.state.receivables, 120_000)?.allocations).toEqual([
    { ...b, amount: 120_000 },
  ])
  expect(
    recordCollectionSplit(
      result.state,
      { ...partial, amount: 50_000, allocations: [{ ...b, amount: 50_000 }] },
      recordId,
    ).ok,
  ).toBe(false)
  const reconciled = reconcileRealBalanceToday(
    result.state,
    { pocketBalances: { operating: 350_000 } },
    dateISO,
  )
  const undone = reverseReceivableCollectionInState(reconciled, 'a', recordId)
  if (!undone.ok) throw new Error(undone.error)
  expect(undone.state.pockets[0]?.balance).toBe(350_000)
})
test('single debt with no extra retains independent collection behavior', () => {
  const single = recordCollectionSplit(
    state,
    { ...input, amount: a.amount, allocations: [a], affectsCash: false },
    recordId,
  )
  expect(single).toMatchObject({ ok: true, collectionId: 'rcol:test' })
  expect(single.state.pockets[0]?.balance).toBe(0)
  expect(deleteReceivableFromState(single.state, 'a').receivables).toHaveLength(1)
})
test('rejects invalid allocations atomically', () => {
  for (const changes of [
    { allocations: [b, b], amount: 340_000 },
    { allocations: [a], extraIncome: 170_000 },
    { allocations: [{ ...a, amount: 420_000 }] },
    { pocketId: 'missing' },
    { dateISO: 'bad' },
    { amount: 420_001 },
  ]) {
    const result = recordCollectionSplit(state, { ...input, ...changes }, recordId)
    expect(result.ok).toBe(false)
    expect(result.state).toBe(state)
  }
  expect(
    isCompleteSplit(
      [debt('a', 250_000), { ...debt('b', 170_000), debtor: 'María' }],
      420_000,
      input,
    ),
  ).toBe(false)
})
