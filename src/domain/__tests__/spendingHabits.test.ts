import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { addDaysISO } from '../format'
import { spendingHabits } from '../spendingHabits'
import type { FinancialState, LedgerEntry } from '../types'

const today = '2026-01-08'
function history(ages: number[], amounts: number[] = []): FinancialState {
  const state = createEmptyFinancialState('2025-10-01')
  state.rules = ages.map((age, i) => ({
    id: `r${i}`,
    title: 'Almuerzo',
    category: i % 2 ? 'Alimentación' : 'Comida',
    frequency: 'once',
    startDateISO: addDaysISO(today, -age),
    active: true,
    kind: 'expense',
    pocketId: 'operating',
    amount: amounts[i] ?? 10000,
  }))
  state.ledger = state.rules.map((rule, i) => ({
    kind: 'rule_payment',
    id: `le-${i}`,
    sourceId: rule.id,
    occurrenceKey: `${rule.id}:${rule.startDateISO}`,
    title: rule.title,
    category: rule.category,
    effectiveDateISO: rule.startDateISO,
    recordedDateISO: today,
    amount: -rule.amount,
    pocketDeltas: { operating: -rule.amount },
    cashAffected: true,
  }))
  return state
}

test('requires four separate active weeks and activity within two weeks', () => {
  for (const ages of [[], [1, 2, 3, 4, 5, 6], [1, 8, 15, 0, -1, 57], [15, 22, 29, 36, 43, 50]]) {
    expect(spendingHabits(history(ages), today)).toBeUndefined()
  }
  expect(spendingHabits(history([14, 21, 28, 35]), today)?.weeks).toBe(5)
})

test('uses effective dates across years, merges aliases and totals each week before taking the median', () => {
  const state = history([1, 7, 8, 15, 22], [7000, 3000, 12000, 20000, 9000000])
  const original = JSON.stringify(state)
  expect(spendingHabits(state, today)).toEqual({
    weeks: 4,
    categories: [{ category: 'Alimentación', weekly: 16000 }],
  })
  expect(JSON.stringify(state)).toBe(original)
})

test('retains weeks without purchases and discards isolated categories', () => {
  const state = history([1, 22, 29, 56, 1, 5])
  state.ledger![4]!.category = 'Transporte'
  state.ledger![5]!.category = 'Ropa'
  expect(spendingHabits(state, today)).toEqual({
    weeks: 8,
    categories: [{ category: 'Alimentación', weekly: 5000 }],
  })
})

test('ignores transfers, card charges, debts, estimated dates, vehicles and unpaid historical cash', () => {
  for (const override of [
    { kind: 'pocket_transfer' },
    { kind: 'card_purchase' },
    { kind: 'debt_payment' },
    { kind: 'receivable_disbursement' },
    { kind: 'yield_accrual' },
    { kind: 'balance_adjustment' },
    { cashAffected: false },
    { vehicleId: 'moto' },
    { estimatedDate: true },
    { category: 'Servicios' },
    { sourceId: 'removed' },
    { amount: 5000 },
  ] satisfies Partial<LedgerEntry>[]) {
    const state = history([1, 8, 15, 22])
    Object.assign(state.ledger![0]!, override)
    expect(spendingHabits(state, today)).toBeUndefined()
  }
})

test('neither scheduled nor orphaned purchases train the forecast', () => {
  const state = history([1, 8, 15, 22])
  state.rules[0]!.frequency = 'monthly'
  expect(spendingHabits(state, today)).toBeUndefined()
  state.rules.shift()
  expect(spendingHabits(state, today)).toBeUndefined()
})

test('respects category corrections, cancellations and net refunds even after the trial week', () => {
  const state = history([1, 8, 15, 22], [10000, 15000, 20000, 25000])
  const entries = state.ledger!
  const original = entries[2]!
  entries.push({
    ...original,
    kind: 'expense_refund',
    id: 'refund',
    sourceRecordId: original.id,
    amount: 10000,
    effectiveDateISO: today,
  })
  expect(spendingHabits(state, today)?.categories[0]?.weekly).toBe(12500)
  entries.push({
    ...original,
    kind: 'rule_payment_reversal',
    id: 'cancel',
    amount: 15000,
    reversesId: entries[1]!.id,
  })
  expect(spendingHabits(state, today)).toBeUndefined()
  const edited = history([1, 8, 15, 22])
  const entry = edited.ledger![0]!
  edited.paidOccurrenceSnapshots = {
    [entry.occurrenceKey!]: {
      category: 'Transporte',
      kind: 'expense',
      title: 'Taxi',
      amount: entry.amount,
      pocketId: 'operating',
      scheduledDateISO: entry.effectiveDateISO,
      paidAtISO: entry.effectiveDateISO,
    },
  }
  expect(spendingHabits(edited, today)).toBeUndefined()
})
