import { expect, test } from 'bun:test'
import { buildAssistantSnapshot } from '../assistantBridge/snapshot'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { monthlyExpensesByCategory } from '../budgets'
import { buildClosingSummary } from '../closing'
import { economicEntriesOverlappingRange, summarizeLedger } from '../ledger'
import { setOccurrencePaid } from '../occurrencePayment'
import { resolvePayCycle } from '../payCycle'
import { operatingBalance } from '../pockets'
import { projectCashFlow } from '../projection'
import {
  recordCollectionSplit,
  reverseReceivableCollectionInState,
  upsertReceivableInState,
} from '../receivable'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import type { FinancialState } from '../types'

const day = '2026-12-14'
const split = 'split:danilo'
function setup() {
  let state = createEmptyFinancialState('2026-11-30')
  state.pockets[0]!.balance = 350_000
  state.rules.push(
    {
      id: 'lunch',
      kind: 'expense',
      category: 'Alimentación',
      title: 'Almuerzo',
      amount: 18000,
      active: true,
      pocketId: 'operating',
      frequency: 'once',
      startDateISO: day,
    },
    {
      id: 'salary',
      kind: 'income',
      category: 'Salario',
      title: 'Salario',
      amount: 1500000,
      active: true,
      pocketId: 'operating',
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
      startDateISO: '2026-11-30',
    },
  )
  const key = `lunch:${day}`
  state = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, day)
  for (const title of ['Cena', 'Viaje']) {
    state = upsertReceivableInState(
      state,
      title,
      {
        title,
        debtor: 'Danilo',
        amount: title === 'Cena' ? 200_000 : 220_000,
        expectedDateISO: '2026-12-29',
        collected: false,
      },
      { todayISO: day, deductFromOperating: title === 'Viaje' },
    ).state
  }
  return state
}
function collect(state: FinancialState, extraIncome = 0, affectsCash = true) {
  const result = recordCollectionSplit(
    state,
    {
      amount: 420000 + extraIncome,
      extraIncome,
      allocations: [
        { receivableId: 'Cena', amount: 200000 },
        { receivableId: 'Viaje', amount: 220000 },
      ],
      dateISO: day,
      affectsCash,
    },
    split,
  )
  if (!result.ok) throw new Error(result.error)
  return result.state
}
function restore(state: FinancialState) {
  const result = importBackupJson(exportBackupJson(state))
  if (!result.ok) throw new Error(result.error)
  return result.state
}
test('Danilo: principal moves cash once and is absent from budgets and closing', () => {
  const pending = setup()
  expect(operatingBalance(pending)).toBe(112000)
  const snapshot = buildAssistantSnapshot(
    pending,
    projectCashFlow(pending, { startDateISO: day, horizonDays: 30 }),
    day,
  )
  expect(snapshot.currentMonth).toMatchObject({
    paidExpense: 18000,
    committedIncomePending: 3000000,
  })
  expect(snapshot.upcomingItems.some((event) => event.source === 'receivable')).toBe(true)
  const state = restore(collect(pending))
  expect(operatingBalance(state)).toBe(532000)
  expect(summarizeLedger(state, day, day)).toMatchObject({
    income: 0,
    expense: 18000,
    net: -18000,
    cashIncome: 420000,
    cashExpense: 238000,
  })
  expect(monthlyExpensesByCategory(state, day)).toEqual({ Alimentación: 18000 })
  expect(
    economicEntriesOverlappingRange(state, day, day, 'activity').map((row) => row.amount),
  ).toEqual([-18000, -220000, 420000])
  const next = '2026-12-15'
  expect(
    buildClosingSummary(state, resolvePayCycle(state, [15, 30], next), [], next),
  ).toMatchObject({ income: 0, expenses: 18000, movementCount: 1 })
})
for (const legacy of [true, false])
  test(`extra income and reversal across months (legacy ${legacy})`, () => {
    const paid = collect(setup(), 30000)
    if (legacy) for (const entry of paid.ledger ?? []) delete entry.principal
    const state = restore(paid)
    expect(summarizeLedger(state, day, day)).toMatchObject({
      income: 30000,
      expense: 18000,
      cashIncome: 450000,
    })
    expect(economicEntriesOverlappingRange(state, day, day).at(-1)).toMatchObject({
      amount: 30000,
      category: 'Ingreso extra',
    })
    const jan = '2027-01-01'
    const reversed = reverseReceivableCollectionInState(state, 'Viaje', split, jan)
    if (!reversed.ok) throw new Error(reversed.error)
    const saved = restore(reversed.state)
    expect(summarizeLedger(saved, day, jan)).toMatchObject({
      income: 0,
      expense: 18000,
      cashIncome: 0,
    })
    expect(summarizeLedger(saved, jan, jan)).toMatchObject({
      income: -30000,
      expense: 0,
      cashIncome: -450000,
    })
    expect(operatingBalance(saved)).toBe(112000)
    expect(monthlyExpensesByCategory(saved, jan)).toEqual({})
  })
test('a collection already reflected in the balance leaves cash unchanged', () => {
  const state = collect(setup(), 0, false)
  expect(operatingBalance(state)).toBe(112000)
  expect(summarizeLedger(state, day, day)).toMatchObject({
    income: 0,
    cashIncome: 0,
    expense: 18000,
  })
})
