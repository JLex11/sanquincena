import { expect, test } from 'bun:test'
import { type DebtChoice, initialDebtSplit, payableGroups, reviewDebtSplit } from '../debtSplit'

function choice(id: string, dueAmount: number, maximum = 500000): DebtChoice {
  return {
    kind: 'debt',
    id,
    title: id,
    detail: '',
    debtId: id,
    dueDateISO: '2026-12-15',
    pocketId: 'operating',
    suggested: false,
    dueAmount,
    maximum,
  }
}

const debts = [choice('a', 200000, 200000), choice('b', 220000)]

test('choose a recipient before prefilling, never mix multiple people by amount', () => {
  const rows = [
    { ...debts[0]!, creditor: 'Danilo' },
    { ...debts[1]!, creditor: 'DANILO' },
    { ...choice('c', 420000), creditor: 'Banco' },
  ]
  const groups = payableGroups(rows, 420000)
  expect(groups.map((g) => g.rows.length)).toEqual([2, 1])
  expect([...initialDebtSplit(rows, 840000).values()]).toEqual([0, 0, 0])
  expect([...initialDebtSplit(groups[0]!.rows, 420000).values()]).toEqual([200000, 220000])
})

test('prefills a complete exact match even if one debt cannot take the entire transfer', () => {
  const amounts = initialDebtSplit(debts, 420000)
  const split = reviewDebtSplit(debts, 420000, amounts)
  expect(split.complete).toBe(true)
  expect(split.left).toBe(0)
  expect(split.parts).toEqual([
    { id: 'a', amount: 200000 },
    { id: 'b', amount: 220000 },
  ])
})

test('a custom split needs two valid payments and no surplus or deficit', () => {
  const amounts = initialDebtSplit(debts, 300000)
  const check = () => reviewDebtSplit(debts, 300000, amounts)
  expect(check().left).toBe(300000)
  amounts.set('b', 300000)
  expect(check().complete).toBe(false)
  amounts.set('a', 100000)
  expect(check().left).toBe(-100000)
  expect(check().complete).toBe(false)
  amounts.set('b', 200000)
  expect(check().complete).toBe(true)
  amounts.set('a', 210000)
  amounts.set('b', 90000)
  expect(check().complete).toBe(false)
  expect(check().invalid).toBe(true)
})

test('the first chosen debt anchors the request and stale amounts cannot complete it', () => {
  const options = [choice('old', 100000), ...debts]
  const amounts = new Map([
    ['a', 100000],
    ['b', 120000],
  ])
  expect(reviewDebtSplit(options, 220000, amounts).first?.id).toBe('a')
  expect(reviewDebtSplit([choice('new', 100000), debts[1]!], 220000, amounts).complete).toBe(false)
})
