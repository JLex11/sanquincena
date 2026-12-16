import { expect, test } from 'bun:test'
import type { Debt } from '../../../domain/types'
import { groupUpcomingDebts } from '../creditorGroups'

function row(id: string, creditor?: string) {
  const debt: Debt = {
    id,
    creditor,
    name: 'Préstamo de Danilo',
    kind: 'loan',
    balance: 200000,
    monthlyPayment: 50000,
    active: true,
    extraPayments: [],
    annualRateEA: 0,
    cutoffDay: 1,
    paymentDay: 15,
  }
  return { debt }
}

test('creditors preserve the nearest installment order and sum balances only within explicit parties', () => {
  const result = groupUpcomingDebts([
    row('a', 'Danilo Cruz'),
    row('b', 'Banco'),
    row('c', ' DANILO   cruz '),
    row('d', 'Danílo Cruz'),
    row('e'),
    row('f'),
  ])
  expect(result.map((group) => group.rows.map((item) => item.debt.id))).toEqual([
    ['a', 'c'],
    ['b'],
    ['d'],
    ['e'],
    ['f'],
  ])
  expect(result[0]?.total).toBe(400000)
  expect(result[0]?.creditor).toBe('Danilo Cruz')
})
