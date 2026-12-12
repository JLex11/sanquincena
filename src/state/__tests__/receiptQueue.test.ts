import { describe, expect, test } from 'bun:test'
import type { ReceiptItem } from '../../storage/receiptRepository'

// The queue selector can run without the scanner and model native bindings.
const { mock } = (await import('bun:test')) as unknown as {
  mock: { module: (specifier: string, factory: () => unknown) => void }
}
mock.module('app-receiptscanner', () => ({ ReceiptScanner: class {} }))
mock.module('app-localassistantmodel', () => ({ LocalAssistantModel: class {} }))

const { nextQueuedReceipt } = await import('../ReceiptStore')

function item(id: string, status: ReceiptItem['status'], createdAtISO: string): ReceiptItem {
  return {
    id,
    createdAtISO,
    source: 'photo_picker',
    pageFileNames: [`${id}.jpg`],
    thumbnailFileNames: [`${id}-thumb.jpg`],
    contentHash: id,
    status,
    combined: false,
    attempts: 0,
  }
}

describe('receipt OCR queue selection', () => {
  test('picks the oldest queued capture in a single pass', () => {
    const items = [
      item('later', 'queued', '2026-03-10T10:00:00.000Z'),
      item('processing', 'processing', '2026-03-09T09:00:00.000Z'),
      item('earliest', 'queued', '2026-03-10T09:00:00.000Z'),
      item('review', 'review', '2026-03-08T09:00:00.000Z'),
    ]
    expect(nextQueuedReceipt(items)?.id).toBe('earliest')
  })

  test('preserves document order for equal creation timestamps', () => {
    const items = [
      item('review', 'review', '2026-03-10T08:00:00.000Z'),
      item('first', 'queued', '2026-03-10T09:00:00.000Z'),
      item('second', 'queued', '2026-03-10T09:00:00.000Z'),
    ]
    expect(nextQueuedReceipt(items)?.id).toBe('first')
  })

  test('skips shared images held for the destination chooser', () => {
    const held = {
      ...item('held', 'queued', '2026-03-10T09:00:00.000Z'),
      awaitingDestination: true,
    }
    const next = item('next', 'queued', '2026-03-10T10:00:00.000Z')
    expect(nextQueuedReceipt([held, next])?.id).toBe('next')
    expect(nextQueuedReceipt([held])).toBeUndefined()
  })

  test('returns undefined when nothing is queued', () => {
    expect(nextQueuedReceipt([])).toBeUndefined()
    expect(
      nextQueuedReceipt([
        item('a', 'registered', '2026-03-10T09:00:00.000Z'),
        item('b', 'failed', '2026-03-10T10:00:00.000Z'),
      ]),
    ).toBeUndefined()
  })
})
