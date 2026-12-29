import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { balanceReview } from '../balanceReview'
import { toRuleInput } from '../chat/draft'
import { buildClosingSummary } from '../closing'
import { draftFor } from '../inbox/interpret'
import { findInboxLedgerDuplicate } from '../inbox/ledgerDuplicate'
import type { TransactionObservation } from '../inbox/types'
import { preparePaidRule } from '../paidRule'
import { resolvePayCycle } from '../payCycle'
import { findLedgerDuplicate, findReceiptAdjustment } from '../receipt/identity'
import type { ReceiptObservation } from '../receipt/types'
import { reconcileRealBalanceToday } from '../reconciliation'
import { removeRecording } from '../recordedEdit'
import type { FinancialState } from '../types'

const date = '2026-12-20'
const message: TransactionObservation = {
  issuerId: 'nequi',
  type: 'purchase',
  direction: 'expense',
  currency: 'COP',
  amount: 45_000,
  merchant: 'Éxito',
  occurredAtISO: date,
  dateSource: 'message',
  isInstallment: false,
  confidence: 1,
  evidence: { amount: { start: 0, end: 6 } },
  warnings: [],
}
const receipt: ReceiptObservation = {
  kind: 'purchase',
  direction: 'expense',
  currency: 'COP',
  amount: message.amount,
  merchant: message.merchant,
  occurredAtISO: date,
  dateSource: 'document',
  confidence: 1,
  evidence: {},
  warnings: [],
}

function initial() {
  const state = createEmptyFinancialState('2026-12-01')
  state.pockets[0]!.balance = 100_000
  return state
}

function record(state: FinancialState, id: string, affectsCash: boolean) {
  const result = preparePaidRule(state, toRuleInput(draftFor(message), date), id, affectsCash, date)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function closing(state: FinancialState) {
  const today = '2026-12-31'
  return buildClosingSummary(state, resolvePayCycle(state, [15, 30], today), [], today)
}

test('a reconciled expense recorded as history contributes once to closing without a second debit', () => {
  const adjusted = reconcileRealBalanceToday(initial(), { totalBalance: 55_000 }, date)
  expect(closing(adjusted)).toMatchObject({ expenses: 0, movementCount: 0 })
  expect(findInboxLedgerDuplicate(adjusted, message)).toBeUndefined()
  expect(findLedgerDuplicate(adjusted.ledger!, receipt)).toBeUndefined()
  expect(findReceiptAdjustment(adjusted.ledger!, receipt, 'operating')?.kind).toBe(
    'balance_adjustment',
  )
  expect(findReceiptAdjustment(adjusted.ledger!, receipt, 'other')).toBeUndefined()
  expect(
    findReceiptAdjustment(adjusted.ledger!, { ...receipt, direction: 'income' }, 'operating'),
  ).toBeUndefined()
  expect(
    findReceiptAdjustment(
      adjusted.ledger!,
      { ...receipt, occurredAtISO: '2026-12-19' },
      'operating',
    ),
  ).toBeUndefined()
  const recorded = record(adjusted, 'history', false)
  expect(recorded.pockets[0]!.balance).toBe(55_000)
  expect(findInboxLedgerDuplicate(recorded, message)).toMatchObject({ cashAffected: false })
  expect(findLedgerDuplicate(recorded.ledger!, receipt)).toMatchObject({ cashAffected: false })
  expect(closing(recorded)).toMatchObject({ expenses: 45_000, movementCount: 1 })
})

test('both capture channels recognize a debit and undoing a second copy restores cash and closing', () => {
  const once = record(initial(), 'first', true)
  const match = findLedgerDuplicate(once.ledger!, receipt)
  expect(match?.occurrenceKey).toBe(`first:${date}`)
  expect(findInboxLedgerDuplicate(once, message)?.id).toBe(match?.id)
  const twice = record(once, 'second', true)
  expect(closing(twice)).toMatchObject({ expenses: 90_000, movementCount: 2 })
  const [review] = balanceReview(twice, [], 'operating', 45_000, date)
  if (review?.kind !== 'duplicate') throw new Error('Expected an editable duplicate')
  const corrected = removeRecording(twice, review.occurrenceKey, date)
  expect(corrected.pockets[0]!.balance).toBe(55_000)
  expect(closing(corrected)).toMatchObject({ expenses: 45_000, income: 0, movementCount: 1 })
})
