import { expect, test } from 'bun:test'
import type { Receivable, ReceivableCollectionRecord } from '../../../domain/types'
import { receivableBreakdown } from '../receivableBreakdown'

const today = '2026-04-15'
const account: Receivable = {
  id: 'a',
  debtor: 'Ana Ruiz',
  title: 'Préstamo',
  amount: 100_000,
  expectedDateISO: today,
  collected: false,
  includedInProjection: true,
}
const payment: ReceivableCollectionRecord = {
  id: 'p',
  amount: 30_000,
  dateISO: '2026-04-10',
  pocketId: 'operating',
  cashAffected: true,
}

test('sin cuentas no hay importes ni grupos para ningún filtro', () => {
  const result = receivableBreakdown([], today)
  expect(result.total).toBe(0)
  expect(result.outstanding).toBe(0)
  expect(result.totals).toEqual({ recovered: 0, pending: 0, overdue: 0 })
  for (const key of [undefined, 'recovered', 'pending', 'overdue'] as const) {
    expect(result.groupsFor(key)).toEqual([])
  }
})

test('solo el saldo de un abono parcial pasa a vencido al día siguiente', () => {
  const accounts = [{ ...account, collections: [payment] }]
  const due = receivableBreakdown(accounts, today)
  const late = receivableBreakdown(accounts, '2026-04-16')
  expect(due.totals).toEqual({ recovered: 30_000, pending: 70_000, overdue: 0 })
  expect(late.totals).toEqual({ recovered: 30_000, pending: 0, overdue: 70_000 })
  expect(late.groupsFor('pending')).toEqual([])
  expect(late.groupsFor('recovered')[0]?.collectedTotal).toBe(30_000)
  expect(late.groupsFor('overdue')[0]?.pendingTotal).toBe(70_000)
})

test('revertir el único abono devuelve todo al saldo y quita la cuenta de recuperado', () => {
  const result = receivableBreakdown(
    [{ ...account, collections: [{ ...payment, reversed: true }] }],
    today,
  )
  expect(result.totals).toEqual({ recovered: 0, pending: 100_000, overdue: 0 })
  expect(result.groupsFor('recovered')).toEqual([])
})

test('una cuenta histórica cobrada sin registros de abonos se recuperó por completo', () => {
  const result = receivableBreakdown([{ ...account, collected: true }], today)
  expect(result.outstanding).toBe(0)
  expect(result.total).toBe(100_000)
  expect(result.groupsFor('recovered')[0]?.collectedTotal).toBe(result.total)
  expect(result.groupsFor('pending')).toEqual([])
  expect(result.groupsFor('overdue')).toEqual([])
})

test('cada filtro agrupa por persona solo las cuentas que contribuyen a su importe', () => {
  const result = receivableBreakdown(
    [
      { ...account, expectedDateISO: '2026-04-14', collections: [payment] },
      { ...account, id: 'b', debtor: ' ANA  RUIZ ', amount: 50_000, collected: true },
      { ...account, id: 'c', amount: 10_000 },
      { ...account, id: 'd', debtor: 'Luis', expectedDateISO: '2026-04-20', amount: 20_000 },
    ],
    today,
  )
  expect(result.total).toBe(180_000)
  expect(result.outstanding).toBe(100_000)
  expect(result.totals).toEqual({ recovered: 80_000, pending: 30_000, overdue: 70_000 })
  expect(result.groupsFor()).toHaveLength(2)
  expect(result.groupsFor('recovered').map((g) => g.collectedTotal)).toEqual([80_000])
  expect(result.groupsFor('pending').map((g) => g.pendingTotal)).toEqual([10_000, 20_000])
  expect(result.groupsFor('overdue').map((g) => g.pendingTotal)).toEqual([70_000])
})
