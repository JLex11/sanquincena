import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { updateOccurrenceException } from '../../../domain/occurrenceException'
import {
  registerOccurrencePartialPayment,
  setOccurrencePaid,
} from '../../../domain/occurrencePayment'
import { projectCashFlow } from '../../../domain/projection'
import type { FinancialState } from '../../../domain/types'
import { overdueExpense, postponeExpense, skippedRuleDetail } from '../overdueRule'

const today = '2026-12-15'
const key = 'rent:2026-12-05'
const state: FinancialState = {
  ...createEmptyFinancialState('2026-12-01'),
  rules: [
    {
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      frequency: 'monthly',
      startDateISO: '2026-12-01',
      dayOfMonth: 5,
      amount: 900000,
      pocketId: 'operating',
      active: true,
      category: 'Vivienda',
    },
  ],
  exceptions: {
    [key]: {
      key,
      ruleId: 'rent',
      originalDateISO: '2026-12-05',
      overrideAmount: 850000,
      overrideTitle: 'Arriendo con descuento',
    },
  },
}
function events(input: FinancialState) {
  return projectCashFlow(input, { startDateISO: today, horizonDays: 30 }).timelineEvents
}
const event = events(state).find((row) => row.key === key)!

test('postpone changes only this date and preserves overrides, pocket and next payment', () => {
  expect(overdueExpense(event, today)).toBe(true)
  expect(postponeExpense(event, state.exceptions[key], today, '2026-12-14')).toBeUndefined()
  const change = postponeExpense(event, state.exceptions[key], today, '2026-12-21')
  expect(change).toBeDefined()
  const result = updateOccurrenceException(state, key, change)
  if (!result.ok) throw Error(result.error)
  const rows = events(result.state)
  const updated = rows.find((row) => row.key === key)!
  expect(updated.scheduledDateISO).toBe('2026-12-21')
  expect(overdueExpense(updated, today)).toBe(false)
  expect(updated.amount).toBe(-850000)
  expect(updated.title).toBe('Arriendo con descuento')
  expect(rows.find((row) => row.key === 'rent:2027-01-05')?.amount).toBe(-900000)
  expect(result.state.pockets).toEqual(state.pockets)
})

test('a past skipped bill stays reversible in detail even after leaving the projection', () => {
  const result = updateOccurrenceException(state, key, { ...state.exceptions[key]!, skipped: true })
  if (!result.ok) throw Error(result.error)
  expect(events(result.state).some((row) => row.key === key)).toBe(false)
  const skipped = skippedRuleDetail(result.state, key)!
  expect(skipped.ruleId).toBe('rent')
  expect(overdueExpense(skipped, today)).toBe(false)
  expect(
    skippedRuleDetail({ ...result.state, paidOccurrenceKeys: { [key]: true } }, key),
  ).toBeUndefined()
  const restored = updateOccurrenceException(result.state, key, state.exceptions[key])
  if (!restored.ok) throw Error(restored.error)
  expect(events(restored.state)).toEqual(events(state))
})

test('a partial bill can only pay its remainder, including a history-only correction', () => {
  const partial = registerOccurrencePartialPayment(state, key, event, {
    amount: 300000,
    dateISO: '2026-12-07',
  })
  if (!partial.ok) throw Error(partial.error)
  const row = events(partial.state).find((row) => row.key === key)!
  expect(overdueExpense(row, today)).toBe(true)
  expect(postponeExpense(row, state.exceptions[key], today, '2026-12-16')).toBeUndefined()
  const paid = setOccurrencePaid(partial.state, key, true, row, true, today)
  expect(paid.pockets.find((p) => p.id === 'operating')?.balance).toBe(-850000)
  const included = setOccurrencePaid(partial.state, key, true, row, false, today)
  expect(included.pockets).toEqual(partial.state.pockets)
  expect(included.paidOccurrenceKeys[key]).toBe(true)
})
