import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { appendLedgerEntry } from '../../ledger'
import { registerOccurrencePartialPayment, setOccurrencePaid } from '../../occurrencePayment'
import { correctPayment } from '../../recordedEdit'
import { buildRuleOccurrenceEvent } from '../../ruleOccurrence'
import type { FinancialState } from '../../types'
import type { ChatReceipt, ChatUndo } from '../receipt'
import { isMovementReceiptCurrent, movementReceiptVersion } from '../receiptVersion'

const day = '2026-12-14'
const rent = {
  id: 'rent',
  title: 'Arriendo',
  amount: 900000,
  category: 'Hogar',
  kind: 'expense',
  pocketId: 'operating',
  active: true,
  frequency: 'monthly',
  dayOfMonth: 14,
  startDateISO: day,
} as const
const event = buildRuleOccurrenceEvent(rent, day)!
const occurrenceKey = event.key
const plan = createEmptyFinancialState(day)
plan.rules.push(rent)
const paid = setOccurrencePaid(plan, occurrenceKey, true, event)

function receipt(state: FinancialState, undo: ChatUndo): ChatReceipt {
  const item = { undo, summary: 'Arriendo' }
  const movementVersion = movementReceiptVersion(state, item)
  if (!movementVersion) throw Error('Missing receipt version')
  return { ...item, movementVersion }
}

test('a corrected, removed, refunded or repaid installment invalidates the old receipt', () => {
  const turn = receipt(paid, { kind: 'unpay_occurrence', occurrenceKey })
  expect(isMovementReceiptCurrent(paid, turn)).toBe(true)
  expect(
    isMovementReceiptCurrent(JSON.parse(JSON.stringify(paid)), JSON.parse(JSON.stringify(turn))),
  ).toBe(true)
  const pending = setOccurrencePaid(paid, occurrenceKey, false)
  expect(isMovementReceiptCurrent(pending, turn)).toBe(false)
  expect(
    isMovementReceiptCurrent(setOccurrencePaid(pending, occurrenceKey, true, event), turn),
  ).toBe(false)
  const fixed = correctPayment(paid, occurrenceKey, { ...rent, pocketId: 'remunerated' }, day)
  expect(isMovementReceiptCurrent(fixed, turn)).toBe(false)
  const refunded = appendLedgerEntry(paid, {
    kind: 'expense_refund',
    title: 'Devolución',
    category: 'Hogar',
    amount: 20000,
    pocketDeltas: { operating: 20000 },
    effectiveDateISO: day,
    recordedDateISO: day,
    sourceRecordId: paid.ledger![0]!.id,
  })
  expect(isMovementReceiptCurrent(refunded, turn)).toBe(false)
})

test('later payments on the plan prevent deleting it but unrelated payments leave receipts usable', () => {
  const turn = receipt(paid, { kind: 'register_and_pay', ruleId: rent.id, occurrenceKey })
  const onlyPayment = receipt(paid, { kind: 'unpay_occurrence', occurrenceKey })
  const later = buildRuleOccurrenceEvent(rent, '2027-01-14')!
  const next = setOccurrencePaid(paid, later.key, true, later)
  expect(isMovementReceiptCurrent(next, turn)).toBe(false)
  expect(isMovementReceiptCurrent({ ...next, ledger: paid.ledger }, turn)).toBe(false)
  expect(isMovementReceiptCurrent(next, onlyPayment)).toBe(true)
  const other = { ...rent, id: 'rent-other' }
  const otherEvent = buildRuleOccurrenceEvent(other, day)!
  expect(
    isMovementReceiptCurrent(
      setOccurrencePaid({ ...paid, rules: [rent, other] }, otherEvent.key, true, otherEvent),
      turn,
    ),
  ).toBe(true)
})

test('editing or partially paying a scheduled expense prevents deleting it via chat', () => {
  const turn = receipt(plan, { kind: 'delete_rule', ruleId: rent.id })
  expect(isMovementReceiptCurrent({ ...plan, rules: [{ ...rent, amount: 800000 }] }, turn)).toBe(
    false,
  )
  const part = registerOccurrencePartialPayment(
    plan,
    occurrenceKey,
    event,
    { amount: 50000, dateISO: day, affectBalance: true },
    day,
  )
  if (!part.ok) throw Error(part.error)
  expect(isMovementReceiptCurrent(part.state, turn)).toBe(false)
  const complete = setOccurrencePaid(part.state, occurrenceKey, true, event)
  const payment = receipt(complete, { kind: 'unpay_occurrence', occurrenceKey })
  expect(isMovementReceiptCurrent(complete, payment)).toBe(true)
  expect(isMovementReceiptCurrent(plan, { ...turn, movementVersion: undefined })).toBe(false)
  expect(
    isMovementReceiptCurrent(plan, {
      summary: 'Cobro',
      undo: { kind: 'uncollect_receivable', receivableId: '1' },
    }),
  ).toBe(true)
})
