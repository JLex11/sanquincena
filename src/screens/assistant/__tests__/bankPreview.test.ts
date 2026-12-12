import { describe, expect, test } from 'bun:test'
import { buildInboxAnswer } from '../../../domain/chat/query/triage'
import type { AnswerTriageRow } from '../../../domain/chat/query/types'
import type { ReceiptItem } from '../../../storage/receiptRepository'
import { isSimpleBankPreview, previewAmount } from '../components/bankPreview'
import { buildTriageSnapshot, triageRevisionOf, visibleInboxTotal } from '../triageSnapshot'

const today = '2026-12-11'
const before = '2026-12-10'
const observation = { type: 'purchase', currency: 'COP', occurredAtISO: today } as const

describe('bank message preview', () => {
  test('reserves tap-to-register for accepted same-day cash messages', () => {
    expect(isSimpleBankPreview('accepted', observation, today, before)).toBe(true)
    expect(isSimpleBankPreview('accepted', { ...observation, type: 'income' }, today, today)).toBe(
      true,
    )
    expect(isSimpleBankPreview('review', observation, today, today)).toBe(false)
    expect(
      isSimpleBankPreview('accepted', { ...observation, type: 'card_payment' }, today, today),
    ).toBe(false)
    expect(
      isSimpleBankPreview('accepted', { ...observation, cardKind: 'credit' }, today, today),
    ).toBe(false)
    expect(isSimpleBankPreview('accepted', { ...observation, currency: 'USD' }, today, today)).toBe(
      false,
    )
    expect(
      isSimpleBankPreview('accepted', { ...observation, occurredAtISO: before }, today, before),
    ).toBe(false)
    expect(isSimpleBankPreview('accepted', observation, today, '2026-12-12')).toBe(false)
  })
  test('distinguishes direction and never implies COP for foreign or missing data', () => {
    expect(previewAmount(45000, 'COP', 'expense')).toBe('-$45.000')
    expect(previewAmount(150000, 'COP', 'income')).toBe('+$150.000')
    expect(previewAmount(12, 'USD')).toBe('USD 12')
    expect(previewAmount(undefined)).toBe('Sin monto')
    expect(previewAmount(Number.NaN)).toBe('Sin monto')
  })
})

describe('triage snapshots', () => {
  test('flags a pending duplicate and handles a missing observation without inventing a date', () => {
    const snapshot = buildTriageSnapshot({
      inboxLoaded: true,
      receiptsLoaded: true,
      receiptItems: [],
      inboxItems: [
        {
          id: '1',
          status: 'review',
          rawPreview: '  Banco  ',
          source: 'paste',
          createdAtISO: '',
          result: { status: 'review', confidence: 0.2, reason: 'ambiguous_amount' },
          duplicateOf: { kind: 'receipt' },
        },
      ],
    })
    expect(snapshot.inbox[0]).toMatchObject({
      title: 'Banco',
      possibleDuplicate: true,
      status: 'review',
      dateISO: '',
    })
    expect(visibleInboxTotal(snapshot.inbox)).toBeUndefined()
  })
  test('only sums visible, known pesos including old rows with no currency', () => {
    const rows: AnswerTriageRow[] = [45000, undefined, 265000, 1000].map((amount, i) => ({
      amount,
      dateISO: today,
      id: String(i),
      status: 'pending',
      title: 'Banco',
    }))
    const answer = buildInboxAnswer({
      inboxLoaded: true,
      inbox: rows,
      receipts: [],
      receiptsLoaded: true,
    })
    if (answer.kind !== 'inbox') throw Error('expected inbox')
    expect(answer.total).toBe(4)
    expect(visibleInboxTotal(answer.items)).toBe(310000)
    expect(visibleInboxTotal([{ ...rows[0]!, currency: 'EUR' }, rows[1]!])).toBeUndefined()
    expect(visibleInboxTotal([])).toBeUndefined()
  })
  test('includes receipt thumbnails and OCR confidence, invalidates stale snapshots and tolerates missing data', () => {
    const item: ReceiptItem = {
      id: '1',
      createdAtISO: today,
      source: 'camera',
      pageFileNames: ['p'],
      thumbnailFileNames: ['small'],
      contentHash: 'abc',
      status: 'review',
      combined: false,
      attempts: 1,
      analysis: {
        status: 'review',
        confidence: 0.92,
        reason: 'date_missing',
        observation: {
          kind: 'purchase',
          direction: 'expense',
          amount: 120000,
          currency: 'COP',
          occurredAtISO: today,
          dateSource: 'received',
          merchant: 'Éxito',
          confidence: 0.92,
          evidence: {},
          warnings: [],
        },
      },
    }
    const snapshot = (receipt: ReceiptItem) =>
      buildTriageSnapshot({
        inboxLoaded: true,
        inboxItems: [],
        receiptsLoaded: true,
        receiptItems: [receipt],
      })
    const original = snapshot(item)
    expect(original.receipts[0]).toMatchObject({
      title: 'Éxito',
      amount: 120000,
      confidence: 0.92,
      thumbnailFileName: 'small',
    })
    expect(triageRevisionOf(snapshot({ ...item, thumbnailFileNames: [] }))).not.toBe(
      triageRevisionOf(original),
    )
    const missing = snapshot({
      ...item,
      analysis: { status: 'review', reason: 'date_missing', confidence: NaN },
      thumbnailFileNames: [],
    })
    expect(missing.receipts[0]?.confidence).toBeUndefined()
    expect(missing.receipts[0]?.thumbnailFileName).toBeUndefined()
    expect(snapshot({ ...item, status: 'registered' }).receipts).toHaveLength(0)
  })
})
