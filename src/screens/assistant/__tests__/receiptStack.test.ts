import { describe, expect, test } from 'bun:test'
import type { ReceiptItem } from '../../../storage/receiptRepository'
import { receiptStackRowModel, summarizeReceiptStack } from '../receiptStack'

function item(overrides: Partial<ReceiptItem> = {}): ReceiptItem {
  return {
    id: 'receipt-1',
    createdAtISO: '2026-12-05T10:00:00.000Z',
    source: 'photo_picker',
    pageFileNames: ['page.jpg'],
    thumbnailFileNames: ['page_thumb.jpg'],
    contentHash: 'hash-1',
    status: 'review',
    combined: false,
    attempts: 0,
    ...overrides,
  }
}

describe('receiptStack', () => {
  test('counts ignored items separately from registered ones', () => {
    const summary = summarizeReceiptStack([
      item({ id: 'registered', status: 'registered' }),
      item({ id: 'ignored', status: 'ignored' }),
    ])
    expect(summary.label).toBe('1 registrado · 1 ignorado')
  })

  test('reports failed receipts instead of «todo listo»', () => {
    const summary = summarizeReceiptStack([item({ id: 'failed', status: 'failed' })])
    expect(summary.label).toBe('1 con error')
    expect(summary.failed).toBe(1)
  })

  test('shows live progress while part of the batch is reading', () => {
    const summary = summarizeReceiptStack([
      item({ id: 'queued', status: 'queued' }),
      item({ id: 'review', status: 'review' }),
    ])
    expect(summary.label).toBe('Leyendo 1 de 2…')
  })

  test('uses the local today for rows that have no analysis yet', () => {
    const model = receiptStackRowModel(
      item({ createdAtISO: '2026-12-05T23:30:00.000Z' }),
      '2026-12-06',
    )
    expect(model.meta.startsWith('06 Dic')).toBe(true)
  })

  test('respects the confirmed date and direction when the OCR had no observation', () => {
    const model = receiptStackRowModel(
      item({
        status: 'registered',
        analysis: {
          status: 'review',
          reason: 'multiple_transactions',
          confidence: 0.2,
          draft: {
            title: 'Depósito',
            pocketId: 'operating',
            kind: 'income',
            amount: 20000,
            startDateISO: '2026-11-28',
            frequency: 'once',
            category: '',
            provenance: { startDate: 'explicit', kind: 'explicit' },
            ambiguousAmount: false,
          },
        },
      }),
      '2026-12-06',
    )
    expect(model.meta).toBe('28 Nov')
    expect(model.amountIsIncome).toBe(true)
  })
})
