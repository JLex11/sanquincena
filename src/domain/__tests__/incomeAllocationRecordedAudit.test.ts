import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { applyIncomeAllocation } from '../incomeAllocation'
import { ledgerBalanceDeltas } from '../ledger'
import { setOccurrencePaid } from '../occurrencePayment'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'

const date = '2026-12-20'
const ids = { debtRecordId: 'debt-payment', transferId: 'goal-transfer' }

function initial() {
  const state = createEmptyFinancialState(date)
  for (const pocket of state.pockets) pocket.balance = 0
  state.rules = [
    {
      id: 'prima',
      title: 'Prima',
      category: 'Prestaciones',
      kind: 'income',
      amount: 1000000,
      pocketId: 'operating',
      frequency: 'once',
      startDateISO: date,
      active: true,
    },
  ]
  state.goals = [
    {
      id: 'goal',
      title: 'Moto',
      targetAmount: 2000000,
      pocketId: 'remunerated',
      createdAtISO: date,
      status: 'active',
    },
  ]
  return state
}

const allocation = {
  amount: 1000000,
  dateISO: date,
  title: 'Ingreso extra',
  category: 'Ingresos',
  goal: { goalId: 'goal', amount: 400000 },
}

test('new income allocation adds income once and transfers without creating money', () => {
  const state = initial()
  const result = applyIncomeAllocation(state, allocation, ids)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  expect(result.applied).toEqual({ income: 1000000, debt: 0, goal: 400000, kept: 600000 })
  expect(result.state.pockets.map((p) => p.balance)).toEqual([600000, 400000])
  expect(ledgerBalanceDeltas(result.state)).toMatchObject({
    operating: 600000,
    remunerated: 400000,
  })
  expect(state.pockets.map((p) => p.balance)).toEqual([0, 0])
})

test('allocation after a paid prima is a second income event, not a redistribution of that occurrence', () => {
  const state = initial()
  const key = `prima:${date}`
  const paid = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, date)
  expect(paid.pockets.map((p) => p.balance)).toEqual([1000000, 0])
  const result = applyIncomeAllocation(paid, allocation, ids)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  expect(result.state.paidOccurrenceKeys[key]).toBe(true)
  expect(result.state.pockets.map((p) => p.balance)).toEqual([1600000, 400000])
  expect(ledgerBalanceDeltas(result.state)).toMatchObject({
    operating: 1600000,
    remunerated: 400000,
  })
  expect(
    result.state.ledger?.filter(
      (entry) => entry.kind === 'rule_payment' && entry.amount === 1000000,
    ),
  ).toHaveLength(2)
  expect(paid.pockets.map((p) => p.balance)).toEqual([1000000, 0])
})

test('invalid destination after a paid prima rejects without changing cash or ledger', () => {
  const state = initial()
  const key = `prima:${date}`
  const paid = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, date)
  const before = JSON.stringify(paid)
  const result = applyIncomeAllocation(
    paid,
    { ...allocation, goal: { goalId: 'missing', amount: 400000 } },
    ids,
  )
  expect(result.ok).toBe(false)
  expect(JSON.stringify(paid)).toBe(before)
})
