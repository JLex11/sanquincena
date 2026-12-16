import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { captureHistory } from '../captureHistory'
import { categorizePaidExpense } from '../expenseCategory'
import { addDaysISO } from '../format'
import { appendLedgerEntry } from '../ledger'
import { setOccurrencePaid } from '../occurrencePayment'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'
import type { FinancialState, MovementRule } from '../types'

const today = '2026-12-16'
const empty = () => createEmptyFinancialState(addDaysISO(today, -100))
function buy(state: FinancialState, age: number, overrides: Partial<MovementRule> = {}) {
  const id = `purchase-${state.rules.length}`
  const date = addDaysISO(today, -age)
  const rule: MovementRule = {
    id,
    title: 'Café Sol',
    kind: 'expense',
    frequency: 'once',
    startDateISO: date,
    active: true,
    amount: 8000,
    category: 'Comida',
    pocketId: 'operating',
    ...overrides,
  }
  const next = { ...state, rules: [...state.rules, rule] }
  const key = `${id}:${date}`
  return setOccurrencePaid(next, key, true, ruleOccurrenceEventFor(next, key)!, true, date)
}
function hint(state: FinancialState) {
  return captureHistory(state, today).match('Cafe sol')
}

test('requires distinct dates and expires on the 91st calendar day, without mutating the state', () => {
  const single = buy(empty(), 0)
  expect(hint(buy(single, 0))).toBeUndefined()
  expect(hint(buy(single, -1))).toBeUndefined()
  const repeated = buy(single, 89)
  const before = JSON.stringify(repeated)
  const history = captureHistory(repeated, today)
  expect(captureHistory(repeated, today)).toBe(history)
  expect(history.match('CAFE SOL')).toEqual({
    title: 'Café Sol',
    category: 'Alimentación',
    pocketId: 'operating',
  })
  expect(captureHistory(repeated, addDaysISO(today, 1)).match('Café Sol')).toBeUndefined()
  expect(JSON.stringify(repeated)).toBe(before)
})

test('normalizes corporate suffixes and accents without merging different businesses', () => {
  const state = buy(buy(empty(), 0), 5, { title: 'CAFE-SOL S.A.S.' })
  const history = captureHistory(state, today)
  expect(history.match('  CAFE   sol LTDA. ')?.title).toBe('Café Sol')
  for (const title of ['Café', 'Café Solar', 'Café Sol Norte', 'Sol Café', 'Café Sol 2'])
    expect(history.match(title)).toBeUndefined()
  expect(history.suggestions('cafe s').map((h) => h.title)).toEqual(['Café Sol'])
  expect(history.suggestions('sol')).toEqual([])
})

test('a changed or ambiguous pocket does not erase an independently consistent category', () => {
  const baseline = buy(buy(empty(), 5), 3)
  const changed = buy(baseline, 1, { pocketId: 'remunerated' })
  expect(hint(changed)).toEqual({ title: 'Café Sol', category: 'Alimentación' })
  expect(hint(buy(changed, 1))).toEqual({ title: 'Café Sol', category: 'Alimentación' })
  const learned = buy(changed, 0, { pocketId: 'remunerated' })
  expect(hint(learned)?.pocketId).toBeUndefined()
  const more = buy(learned, 2, { pocketId: 'remunerated' })
  expect(hint(more)?.pocketId).toBe('remunerated')
  const archived = {
    ...more,
    pockets: more.pockets.map((p) => (p.id === 'remunerated' ? { ...p, archived: true } : p)),
  }
  expect(hint(archived)?.pocketId).toBeUndefined()
})

test('category corrections, reversals and full refunds immediately update suggestions', () => {
  const state = buy(buy(empty(), 3), 0)
  const original = state.ledger![0]!
  const recent = state.ledger![1]!
  expect(hint(state)?.category).toBe('Alimentación')
  const correction = categorizePaidExpense(state, recent.occurrenceKey!, 'Ocio')
  expect(hint(correction)).toEqual({ title: 'Café Sol', pocketId: 'operating' })
  expect(hint(categorizePaidExpense(correction, original.occurrenceKey!, 'Ocio'))?.category).toBe(
    'Ocio',
  )
  expect(
    hint(setOccurrencePaid(state, recent.occurrenceKey!, false, undefined, true, today)),
  ).toBeUndefined()
  const refund = (amount: number) =>
    appendLedgerEntry(state, {
      kind: 'expense_refund',
      effectiveDateISO: today,
      recordedDateISO: today,
      amount,
      title: 'Devolución',
      category: 'Comida',
      sourceRecordId: recent.id,
      pocketDeltas: { operating: amount },
    })
  expect(hint(refund(8000))).toBeUndefined()
  expect(hint(refund(4000))?.category).toBe('Alimentación')
})

test('ignores generic labels, bank references, recurring, historical, vehicle and non-expense events', () => {
  for (const title of [
    'Transferencia · Carmen',
    'Compra',
    'Gasto',
    'Pago tarjeta de crédito',
    'Retiro',
    '*4321',
    'Cuenta 662',
    'Ref #452',
    '123',
    'Compra con tarjeta',
  ]) {
    expect(
      captureHistory(buy(buy(empty(), 2, { title }), 1, { title }), today).suggestions(''),
    ).toEqual([])
  }
  const one = buy(empty(), 0)
  expect(hint(buy(one, 3, { frequency: 'weekly' }))).toBeUndefined()
  expect(hint(buy(one, 3, { kind: 'income' }))).toBeUndefined()
  expect(hint(buy(one, 3, { vehicleId: 'moto' }))).toBeUndefined()
  const state = buy(one, 3)
  for (const override of [
    { kind: 'card_purchase' as const },
    { kind: 'pocket_transfer' as const },
    { cashAffected: false },
    { estimatedDate: true },
    { sourceId: 'gone' },
  ]) {
    expect(
      hint({ ...state, ledger: [state.ledger![0]!, { ...state.ledger![1]!, ...override }] }),
    ).toBeUndefined()
  }
})

test('suggestions rank frequent titles by distinct dates then recency and never expose amounts', () => {
  let state = empty()
  for (const [i, title] of ['Bus', 'Almuerzo', 'Taxi', 'Mercado'].entries()) {
    state = buy(buy(state, i, { title }), i + 5, { title })
  }
  state = buy(state, 12, { title: 'Taxi' })
  const history = captureHistory(state, today)
  expect(history.suggestions('').map((h) => h.title)).toEqual(['Taxi', 'Bus', 'Almuerzo'])
  expect(history.suggestions('mer')[0]).toEqual({
    title: 'Mercado',
    category: 'Alimentación',
    pocketId: 'operating',
  })
})
