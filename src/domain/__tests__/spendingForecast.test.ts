import { expect, test } from 'bun:test'
import { createEmptyFinancialState, exportBackupJson, importBackupJson } from '../backup'
import { buildAnswer } from '../chat/query/engine'
import { addDaysISO } from '../format'
import { setOccurrencePaid } from '../occurrencePayment'
import { projectCashFlow } from '../projection'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import { spendingForecast } from '../spendingForecast'
import type { FinancialState, MovementRule } from '../types'

const today = '2026-12-16'
const day = (i: number) => addDaysISO(today, i)
function expense(
  id: string,
  offset: number,
  amount: number,
  category = 'Alimentación',
): MovementRule {
  return {
    id,
    kind: 'expense',
    frequency: 'once',
    amount,
    category,
    active: true,
    title: id,
    startDateISO: day(offset),
    pocketId: 'operating',
  }
}
function history(amount = 70000) {
  let state = createEmptyFinancialState(day(-30))
  state.initialized = true
  state.pockets[0]!.balance = 350000 + amount * 4
  state.pockets[1]!.balance = 25000
  state.liquidityFloor = 320000
  for (let i = 4; i > 0; i--) {
    const rule = expense(`Lunch${i}`, -7 * i, amount)
    state.rules = [...state.rules, rule]
    const key = `${rule.id}:${rule.startDateISO}`
    state = setOccurrencePaid(
      state,
      key,
      true,
      ruleOccurrenceEventFor(state, key)!,
      true,
      rule.startDateISO,
    )
  }
  return state
}
function project(state: FinancialState, horizonDays = 15) {
  return projectCashFlow(state, { startDateISO: today, horizonDays })
}

test('no projections are fabricated for insufficient history, errors or an empty horizon', () => {
  const state = history()
  const base = project(state)
  expect(spendingForecast(createEmptyFinancialState(today), base, today)).toBeUndefined()
  expect(spendingForecast(state, { ...base, error: 'overflow' }, today)).toBeUndefined()
  expect(spendingForecast(state, project(state, 1), today)).toBeUndefined()
  expect(spendingForecast(state, { ...base, points: [] }, today)).toBeUndefined()
})
test('today, ledger, pockets and pending payments remain unchanged. Chart and assistant share the same daily balances', () => {
  const state = history()
  const base = project(state)
  const before = JSON.stringify({ base, state })
  const f = spendingForecast(state, base, today)!
  expect(f.estimatedSpending).toBe(140000)
  expect(f.points[0]).toEqual(base.points[0]!)
  expect(f.lowestPoint).toMatchObject({
    dateISO: day(14),
    total: 235000,
    operatingBalance: 210000,
    remuneratedBalance: 25000,
    belowFloor: true,
  })
  expect(f.lowestPoint.pocketBalances.operating).toBe(210000)
  expect(f.categories).toEqual([{ category: 'Alimentación', amount: 140000 }])
  expect(buildAnswer({ kind: 'projection', horizonDays: 15 }, state, today, base)).toMatchObject({
    title: 'Con gastos habituales',
    endBalance: 235000,
    breaches: 9,
    lowest: { total: 235000, dateISO: day(14) },
  })
  expect(JSON.stringify({ base, state })).toBe(before)
})
test('planned food absorbs only the corresponding week, without offsetting rent, skipped items or a second week', () => {
  const state = history()
  state.rules.push(
    expense('food', 3, 45000, 'Comida'),
    expense('rent', 2, 100000, 'Vivienda'),
    expense('skip', 4, 10000),
    expense('large', 10, 150000),
  )
  const key = `skip:${day(4)}`
  state.exceptions[key] = { key, ruleId: 'skip', originalDateISO: day(4), skipped: true }
  const base = project(state)
  const f = spendingForecast(state, base, today)!
  expect(f.estimatedSpending).toBe(25000)
  expect(f.projectedEndTotal).toBe(base.projectedEndTotal - 25000)
  expect(f.points[7]?.total).toBe(base.points[7]!.total - 25000)
})
test('a new recurring plan replaces discretionary spending while a previously paid fixed cost remains independent', () => {
  let state = history()
  const established: MovementRule = { ...expense('regular', -7, 30000), frequency: 'weekly' }
  state.rules.push(established, { ...expense('new', 1, 10000), frequency: 'weekly' })
  const key = `regular:${day(-7)}`
  state = setOccurrencePaid(state, key, true, ruleOccurrenceEventFor(state, key)!, true, day(-7))
  expect(spendingForecast(state, project(state), today)?.estimatedSpending).toBe(120000)
})
test('rounding is stable at 90 days and a year, including after a backup', () => {
  const state = history(10001)
  const restored = importBackupJson(exportBackupJson(state))
  if (!restored.ok) throw new Error(restored.error)
  const short = spendingForecast(state, project(state, 90), today)!
  const long = spendingForecast(restored.state, project(restored.state, 365), today)!
  expect(short.points).toEqual(long.points.slice(0, 90))
  expect(long.estimatedSpending).toBe(10001 * 52)
  expect(short.estimatedSpending).toBe(Math.round((10001 * 89) / 7))
})
test('a purchase in the last incomplete week affects both horizons consistently', () => {
  const state = history()
  state.rules.push(expense('bus', 90, 30000))
  const short = spendingForecast(state, project(state, 90), today)!
  const year = project(state, 365)
  expect(short.points).toEqual(spendingForecast(state, year, today)!.points.slice(0, 90))
  expect(buildAnswer({ kind: 'projection', horizonDays: 90 }, state, today, year)).toMatchObject({
    endBalance: short.projectedEndTotal,
  })
})

test('fully covered habits fall back to scheduled cash flows', () => {
  const state = history()
  state.rules.push(expense('food', 5, 70000))
  expect(spendingForecast(state, project(state, 8), today)).toBeUndefined()
})
