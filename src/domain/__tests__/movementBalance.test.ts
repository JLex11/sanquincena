import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { movementBalance, recordedBalances } from '../movementBalance'
import { setOccurrencePaid } from '../occurrencePayment'
import { projectCashFlow } from '../projection'
import { buildRuleOccurrenceEvent } from '../ruleOccurrence'
import { dailyAllowance } from '../safeToSpend'

const day = '2026-12-15'
const lunch = {
  id: 'lunch',
  title: 'Almuerzo',
  amount: 18000,
  kind: 'expense',
  frequency: 'once',
  startDateISO: day,
  category: 'Alimentación',
  pocketId: 'operating',
  active: true,
} as const
const salary = {
  ...lunch,
  id: 'salary',
  title: 'Salario',
  kind: 'income',
  amount: 1500000,
  frequency: 'monthly',
  dayOfMonth: 15,
} as const
const expense = buildRuleOccurrenceEvent(lunch, day)!
const income = buildRuleOccurrenceEvent(salary, day)!
function scenario() {
  const state = createEmptyFinancialState(day)
  state.initialized = true
  state.pockets[0]!.balance = 350000
  state.rules.push(salary, lunch)
  return setOccurrencePaid(state, expense.key, true, expense, true, day)
}
test('el salario previsto no adelanta dinero ni cambia el saldo histórico del almuerzo al cobrarlo', () => {
  const paid = scenario()
  const projection = projectCashFlow(paid, { startDateISO: day, horizonDays: 2 })
  const meal = projection.timelineEvents.find((e) => e.key === expense.key)!
  const payday = projection.timelineEvents.find((e) => e.key === income.key)!
  expect(projection.points[0]?.total).toBe(1832000)
  expect(movementBalance(meal, recordedBalances(paid))).toBe(332000)
  expect(movementBalance(payday, recordedBalances(paid))).toBe(payday.balanceAfter)
  const received = setOccurrencePaid(paid, income.key, true, income, true, day)
  const balances = recordedBalances(received)
  expect(movementBalance(meal, balances)).toBe(332000)
  expect(balances.get(income.key)).toBe(1832000)
  const undone = setOccurrencePaid(received, income.key, false, income, true, day)
  expect(recordedBalances(undone).has(income.key)).toBe(false)
  expect(recordedBalances(undone).get(expense.key)).toBe(332000)
})
test('ingreso ya incluido no se suma otra vez y los datos ausentes no se sustituyen por proyecciones', () => {
  const state = setOccurrencePaid(scenario(), income.key, true, income, false, day)
  const balances = recordedBalances(state)
  expect(balances.get(expense.key)).toBe(332000)
  expect(balances.get(income.key)).toBe(332000)
  const event = { ...expense, paid: true, balanceAfter: 1832000 }
  expect(movementBalance(event, recordedBalances({ ...state, ledger: [] }))).toBeUndefined()
  expect(movementBalance({ ...event, source: 'card_purchase' }, balances)).toBeUndefined()
})
test('el gasto diario en pesos enteros no rebasa el disponible', () => {
  expect(dailyAllowance(10001, 3)).toBe(3333)
  expect(dailyAllowance(332000, 0)).toBe(332000)
  expect(dailyAllowance(1832000, 15)).toBe(122133)
})
