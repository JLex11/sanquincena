import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { setOccurrencePaid } from '../occurrencePayment'
import { alreadyRecorded } from '../paymentDuplicates'
import { findLedgerDuplicate } from '../receipt/identity'
import type { ReceiptObservation } from '../receipt/types'
import { ruleOccurrenceEventFor } from '../ruleOccurrence'

const date = '2026-12-05'
const receipt: ReceiptObservation = {
  kind: 'purchase',
  direction: 'expense',
  amount: 45000,
  currency: 'COP',
  occurredAtISO: date,
  dateSource: 'document',
  merchant: 'Éxito',
  confidence: 0.95,
  evidence: {},
  warnings: [],
}

test('manual payment -> receipt review candidate -> reversal releases the ledger match', () => {
  const initial = createEmptyFinancialState(date)
  initial.pockets[0]!.balance = 100000
  initial.rules = [
    {
      id: 'manual',
      title: 'Éxito',
      category: 'Mercado',
      kind: 'expense',
      amount: 45000,
      pocketId: 'operating',
      frequency: 'once',
      startDateISO: date,
      active: true,
    },
  ]
  const key = `manual:${date}`
  const event = ruleOccurrenceEventFor(initial, key)!
  const paid = setOccurrencePaid(initial, key, true, event, true, date)
  expect(paid.pockets[0]!.balance).toBe(55000)
  const entry = findLedgerDuplicate(paid.ledger ?? [], receipt)
  expect(entry).toMatchObject({ occurrenceKey: key, amount: -45000 })
  expect(alreadyRecorded(paid, initial.rules[0]!, date)?.id).toBe(entry?.id)
  expect(
    findLedgerDuplicate(paid.ledger ?? [], { ...receipt, direction: 'income' }),
  ).toBeUndefined()
  expect(
    findLedgerDuplicate(paid.ledger ?? [], { ...receipt, occurredAtISO: '2026-12-07' }),
  ).toBeUndefined()

  const undone = setOccurrencePaid(paid, key, false, undefined, true, date)
  expect(undone.pockets[0]!.balance).toBe(100000)
  expect(findLedgerDuplicate(undone.ledger ?? [], receipt)).toBeUndefined()
  expect(alreadyRecorded(undone, initial.rules[0]!, date)).toBeUndefined()
})
