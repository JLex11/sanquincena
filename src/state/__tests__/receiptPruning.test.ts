import { describe, expect, test } from 'bun:test'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { keepFileNamesForOpenReceipts } from '../receiptPruning'

function receipt(overrides: Partial<ReceiptItem> = {}): ReceiptItem {
  return {
    id: 'receipt-1',
    createdAtISO: '2026-01-01T00:00:00.000Z',
    source: 'camera',
    pageFileNames: ['page-1.jpg'],
    thumbnailFileNames: ['page-1_thumb.jpg'],
    contentHash: 'hash-1',
    status: 'queued',
    combined: true,
    attempts: 0,
    ...overrides,
  }
}

describe('keepFileNamesForOpenReceipts', () => {
  test('keeps queued, processing and review receipts', () => {
    const names = keepFileNamesForOpenReceipts([
      receipt({ id: 'queued', status: 'queued', pageFileNames: ['queued.jpg'] }),
      receipt({ id: 'processing', status: 'processing', pageFileNames: ['processing.jpg'] }),
      receipt({ id: 'review', status: 'review', pageFileNames: ['review.jpg'] }),
    ])

    expect(names).toEqual(['queued.jpg', 'processing.jpg', 'review.jpg'])
  })

  test('drops registered and ignored receipts but keeps failed ones', () => {
    const names = keepFileNamesForOpenReceipts([
      receipt({ id: 'registered', status: 'registered' }),
      receipt({ id: 'ignored', status: 'ignored' }),
      receipt({ id: 'failed', status: 'failed', pageFileNames: ['failed.jpg'] }),
    ])

    expect(names).toEqual(['failed.jpg'])
  })

  test('returns every page of an open multi-page receipt', () => {
    const names = keepFileNamesForOpenReceipts([
      receipt({
        id: 'multi',
        status: 'review',
        combined: true,
        pageFileNames: ['page-1.jpg', 'page-2.jpg', 'page-3.jpg'],
        thumbnailFileNames: ['page-1_thumb.jpg', 'page-2_thumb.jpg', 'page-3_thumb.jpg'],
      }),
    ])

    expect(names).toEqual(['page-1.jpg', 'page-2.jpg', 'page-3.jpg'])
  })

  test('returns an empty list when there are no receipts', () => {
    expect(keepFileNamesForOpenReceipts([])).toEqual([])
  })

  test('does not repeat a file name shared by several receipts', () => {
    const names = keepFileNamesForOpenReceipts([
      receipt({ id: 'first', status: 'queued' }),
      receipt({ id: 'second', status: 'review' }),
    ])

    expect(names).toEqual(['page-1.jpg'])
  })
})
