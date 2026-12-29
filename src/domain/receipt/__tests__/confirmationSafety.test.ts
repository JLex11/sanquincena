import { expect, test } from 'bun:test'
import type { MovementDraft } from '../../chat/types'
import type { InboxItem } from '../../inbox/inboxItem'
import type { LedgerEntry } from '../../types'
import { withConfirmedDraft } from '../confirm'
import { receiptReviewError, reviewReceipt } from '../confirmationSafety'

const date = '2026-12-20'
const item = { id: 'photo', status: 'review', contentHash: 'hash' }
const draft: MovementDraft = {
  kind: 'expense',
  title: 'Éxito',
  amount: 45_000,
  frequency: 'once',
  startDateISO: date,
  pocketId: 'operating',
  category: 'Mercado',
  provenance: {},
  ambiguousAmount: false,
}
const receipt = withConfirmedDraft(
  { status: 'review', reason: 'multiple_transactions', confidence: 0.3 },
  draft,
  date,
)
const payment: LedgerEntry = {
  id: 'le-1',
  kind: 'rule_payment',
  effectiveDateISO: date,
  recordedDateISO: date,
  amount: -45_000,
  pocketDeltas: { operating: -45_000 },
  cashAffected: true,
  title: 'Éxito',
  category: 'Mercado',
}

test('a payment registered after OCR or a corrected amount requires fresh explicit consent', () => {
  const wrong = withConfirmedDraft(receipt, { ...draft, amount: 4_500 }, date)
  const corrected = withConfirmedDraft(wrong, draft, date)
  expect(
    receiptReviewError(reviewReceipt(item, wrong, [], [], [payment], 'operating')),
  ).toBeUndefined()
  expect(
    receiptReviewError(reviewReceipt(item, corrected, [], [], [], 'operating')),
  ).toBeUndefined()
  const review = reviewReceipt(item, corrected, [], [], [payment], 'operating')
  expect(review.duplicate).toEqual({ kind: 'ledger', id: payment.id })
  expect(receiptReviewError(review)).toBeDefined()
  const consent = { confirmedDuplicateKey: review.duplicateKey }
  expect(receiptReviewError(review, consent)).toBeUndefined()
  const two = reviewReceipt(
    item,
    corrected,
    [],
    [],
    [payment, { ...payment, id: 'le-2' }],
    'operating',
  )
  expect(receiptReviewError(two, consent)).toBeDefined()
  const differentPocket = reviewReceipt(item, corrected, [], [], [payment], 'other')
  expect(receiptReviewError(differentPocket, consent)).toBeDefined()
  const reversed = reviewReceipt(
    item,
    corrected,
    [],
    [],
    [payment, { ...payment, id: 'le-2', reversesId: payment.id, amount: 45_000 }],
    'operating',
  )
  expect(reversed.duplicate).toBeUndefined()
  expect(receiptReviewError(reversed, consent)).toBeDefined()
})

test('a matching adjustment stops auto-registration and offers review without marking a purchase', () => {
  const adjustment: LedgerEntry = { ...payment, kind: 'balance_adjustment' }
  const review = reviewReceipt(item, receipt, [], [], [adjustment], 'operating')
  expect(review.duplicate).toBeUndefined()
  expect(review.adjustmentId).toBe(adjustment.id)
  expect(receiptReviewError(review)).toBeDefined()
  expect(receiptReviewError(review, { displayedAdjustmentId: adjustment.id })).toBeUndefined()
  expect(reviewReceipt(item, receipt, [], [], [adjustment], 'other').adjustmentId).toBeUndefined()
  expect(reviewReceipt(item, receipt, [], [], [adjustment], undefined).adjustmentId).toBeUndefined()
  const earlier = withConfirmedDraft(receipt, { ...draft, startDateISO: '2026-12-19' })
  expect(
    reviewReceipt(item, earlier, [], [], [adjustment], 'operating').adjustmentId,
  ).toBeUndefined()
  expect(
    reviewReceipt(item, receipt, [], [], [{ ...payment, kind: 'opening_balance' }], 'operating')
      .duplicate,
  ).toBeUndefined()
})

test('a new matching inbox item invalidates approval for another photo, ignored items stay out', () => {
  const other = { ...item, id: 'second', contentHash: 'different', analysis: receipt }
  const inbox: InboxItem = {
    id: 'bank',
    source: 'notification',
    rawPreview: 'Éxito',
    status: 'pending',
    createdAtISO: date,
    result: {
      status: 'accepted',
      draft,
      confidence: 1,
      identity: { strongKey: 'bank-1', softKey: 'bank' },
      observation: {
        issuerId: 'nequi',
        type: 'purchase',
        direction: 'expense',
        amount: 45_000,
        currency: 'COP',
        occurredAtISO: date,
        dateSource: 'message',
        merchant: 'Exito',
        isInstallment: false,
        confidence: 1,
        evidence: { amount: { start: 0, end: 6 } },
        warnings: [],
      },
    },
  }
  const review = reviewReceipt(item, receipt, [other], [], [], 'operating')
  expect(review.duplicate).toEqual({ kind: 'receipt', id: 'second' })
  const changed = reviewReceipt(item, receipt, [other], [inbox], [], 'operating')
  expect(receiptReviewError(changed, { confirmedDuplicateKey: review.duplicateKey })).toBeDefined()
  expect(reviewReceipt(item, receipt, [item], [inbox], [], 'operating').duplicate).toEqual({
    kind: 'inbox',
    id: 'bank',
  })
  expect(
    reviewReceipt(
      item,
      receipt,
      [{ ...other, status: 'ignored' }],
      [{ ...inbox, status: 'ignored' }],
      [],
      'operating',
    ).duplicate,
  ).toBeUndefined()
})
