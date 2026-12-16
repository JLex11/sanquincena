import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { appendLedgerEntry } from '../../../domain/ledger'
import { setOccurrencePaid } from '../../../domain/occurrencePayment'
import { buildRuleOccurrenceEvent } from '../../../domain/ruleOccurrence'
import type { MovementRule } from '../../../domain/types'
import { coverTransfer, recentPocketDebits } from '../pocketReview'

test('cover only from one pocket with enough uncommitted cash', () => {
  const positions = new Map([
    [
      'operating',
      { balance: -755000, committed: 900000, goalReserved: 0, remaining: -1655000, outflows: [] },
    ],
    ['goal', { balance: 4200000, committed: 0, goalReserved: 4200000, remaining: 0, outflows: [] }],
    [
      'bank',
      { balance: 2000000, committed: 400000, goalReserved: 0, remaining: 1600000, outflows: [] },
    ],
  ])
  expect(coverTransfer(positions, 'operating')).toBeUndefined()
  positions.set('free', {
    balance: 1655000,
    committed: 0,
    goalReserved: 0,
    remaining: 1655000,
    outflows: [],
  })
  expect(coverTransfer(positions, 'operating')).toEqual({
    from: 'free',
    to: 'operating',
    amount: 1655000,
  })
  expect(coverTransfer(positions, 'bank')).toBeUndefined()
})

test('link the active debit, ignoring reversals and payments already in the balance', () => {
  const date = '2026-12-15'
  const state = createEmptyFinancialState(date)
  const rent: MovementRule = {
    id: 'rent',
    kind: 'expense',
    title: 'Arriendo',
    category: 'Vivienda',
    amount: 900000,
    pocketId: 'operating',
    frequency: 'once',
    startDateISO: date,
    active: true,
  }
  state.rules.push(rent)
  const event = buildRuleOccurrenceEvent(rent, date)!
  const paid = setOccurrencePaid(state, event.key, true, event, true, date)
  const debit = {
    kind: 'rule_payment' as const,
    title: 'Almuerzo',
    category: 'Comida',
    effectiveDateISO: date,
    recordedDateISO: date,
    amount: -18000,
    cashAffected: false,
  }
  const debits = recentPocketDebits(appendLedgerEntry(paid, debit), 'operating', date)
  expect(debits).toHaveLength(1)
  expect(debits[0]).toMatchObject({ delta: -900000, occurrenceKey: event.key })
  expect(recentPocketDebits(paid, 'other', date)).toEqual([])
  expect(
    recentPocketDebits(
      setOccurrencePaid(paid, event.key, false, event, true, date),
      'operating',
      date,
    ),
  ).toEqual([])
})
