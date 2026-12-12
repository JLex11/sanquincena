import { describe, expect, test } from 'bun:test'
import { createMemoryStore } from '../kv'
import {
  createDefaultReceiptSettings,
  emptyReceiptDocument,
  loadReceiptDocument,
  loadReceiptDocumentWithStatus,
  pruneReceiptItems,
  RECEIPT_KEY,
  RECEIPT_SCHEMA_VERSION,
  type ReceiptItem,
  saveReceiptDocument,
} from '../receiptRepository'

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

describe('receiptRepository', () => {
  test('returns defaults for an empty store', () => {
    const document = loadReceiptDocument(createMemoryStore())
    expect(document.items).toEqual([])
    expect(document.settings).toEqual(createDefaultReceiptSettings())
    expect(document.settings.autoRegister).toBe(true)
    expect(document.settings.imageRetentionDays).toBe(30)
  })

  test('ignores a document with another schema version', () => {
    const store = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({ schemaVersion: 99, items: [item()] }),
    })
    expect(loadReceiptDocument(store).items).toEqual([])
  })

  test('reports a corrupt or old-schema payload without losing the raw text', () => {
    const broken = createMemoryStore({ [RECEIPT_KEY]: '{not-json' })
    const brokenResult = loadReceiptDocumentWithStatus(broken)
    expect(brokenResult.corrupted).toBe(true)
    expect(brokenResult.raw).toBe('{not-json')
    expect(brokenResult.document.items).toEqual([])

    const oldSchema = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({ schemaVersion: 99, items: [item()] }),
    })
    const oldResult = loadReceiptDocumentWithStatus(oldSchema)
    expect(oldResult.corrupted).toBe(true)
    expect(oldResult.raw).toContain('"schemaVersion":99')
  })

  test('a valid payload is not reported as corrupt', () => {
    const store = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({
        schemaVersion: RECEIPT_SCHEMA_VERSION,
        items: [item()],
        settings: createDefaultReceiptSettings(),
      }),
    })
    const result = loadReceiptDocumentWithStatus(store)
    expect(result.corrupted).toBe(false)
    expect(result.document.items).toHaveLength(1)
  })

  test('discards invalid items and keeps valid ones', () => {
    const store = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({
        schemaVersion: RECEIPT_SCHEMA_VERSION,
        items: [
          item(),
          { ...item({ id: 'bad-source' }), source: 'unknown' },
          { ...item({ id: 'bad-status' }), status: 'unknown' },
          { ...item({ id: 'bad-pages' }), pageFileNames: 'nope' },
        ],
        settings: { autoRegister: false, imageRetentionDays: 7 },
      }),
    })
    const document = loadReceiptDocument(store)
    expect(document.items.map((entry) => entry.id)).toEqual(['receipt-1'])
    expect(document.settings).toEqual({ autoRegister: false, imageRetentionDays: 7 })
  })

  test('round-trips a clipboard source', () => {
    const store = createMemoryStore()
    saveReceiptDocument(store, {
      schemaVersion: RECEIPT_SCHEMA_VERSION,
      items: [item({ id: 'clipboard-item', source: 'clipboard' })],
      settings: createDefaultReceiptSettings(),
    })
    const loaded = loadReceiptDocument(store)
    expect(loaded.items).toHaveLength(1)
    expect(loaded.items[0]?.source).toBe('clipboard')
  })

  test('round-trips a shared source', () => {
    const store = createMemoryStore()
    saveReceiptDocument(store, {
      schemaVersion: RECEIPT_SCHEMA_VERSION,
      items: [item({ id: 'shared-item', source: 'share' })],
      settings: createDefaultReceiptSettings(),
    })
    const loaded = loadReceiptDocument(store)
    expect(loaded.items).toHaveLength(1)
    expect(loaded.items[0]?.source).toBe('share')
  })

  test('normalizes out-of-range settings', () => {
    const store = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({
        schemaVersion: RECEIPT_SCHEMA_VERSION,
        items: [],
        settings: { autoRegister: 'yes', imageRetentionDays: -4 },
      }),
    })
    const document = loadReceiptDocument(store)
    expect(document.settings.autoRegister).toBe(true)
    expect(document.settings.imageRetentionDays).toBe(1)
  })

  test('never drops open receipts to satisfy the cap', () => {
    const open = [
      item({ id: 'open-1', status: 'queued' }),
      item({ id: 'open-2', status: 'processing' }),
      item({ id: 'open-3', status: 'review' }),
    ]
    const resolved = [
      item({ id: 'done-1', status: 'registered' }),
      item({ id: 'done-2', status: 'ignored' }),
    ]
    const pruned = pruneReceiptItems([...open, ...resolved], '2026-12-05T12:00:00.000Z', 2)
    expect(pruned.map((entry) => entry.id)).toEqual(['open-1', 'open-2', 'open-3'])
  })

  test('pruning keeps open items and drops old resolved ones', () => {
    const now = '2026-12-05T12:00:00.000Z'
    const open = item({ id: 'open', status: 'queued', createdAtISO: '2026-01-01T00:00:00.000Z' })
    const recent = item({
      id: 'recent',
      status: 'registered',
      createdAtISO: '2026-12-01T00:00:00.000Z',
      resolvedAtISO: '2026-12-01T00:00:00.000Z',
    })
    const old = item({
      id: 'old',
      status: 'ignored',
      createdAtISO: '2026-08-01T00:00:00.000Z',
      resolvedAtISO: '2026-08-01T00:00:00.000Z',
    })
    const pruned = pruneReceiptItems([old, recent, open], now)
    expect(pruned.map((entry) => entry.id)).toEqual(['open', 'recent'])
  })

  test('save and load round-trip the document', () => {
    const store = createMemoryStore()
    const document = {
      ...emptyReceiptDocument(),
      items: [item({ status: 'registered' })],
      settings: { autoRegister: false, imageRetentionDays: 14 },
    }
    saveReceiptDocument(store, document)
    const loaded = loadReceiptDocument(store)
    expect(loaded.items).toHaveLength(1)
    expect(loaded.items[0]?.status).toBe('registered')
    expect(loaded.settings).toEqual({ autoRegister: false, imageRetentionDays: 14 })
  })

  test('round-trips awaitingDestination and drops a non-boolean one', () => {
    const store = createMemoryStore()
    saveReceiptDocument(store, {
      ...emptyReceiptDocument(),
      items: [item({ awaitingDestination: true })],
    })
    expect(loadReceiptDocument(store).items[0]?.awaitingDestination).toBe(true)

    const corrupt = createMemoryStore({
      [RECEIPT_KEY]: JSON.stringify({
        schemaVersion: RECEIPT_SCHEMA_VERSION,
        items: [{ ...item(), awaitingDestination: 'yes' }],
        settings: createDefaultReceiptSettings(),
      }),
    })
    expect(loadReceiptDocument(corrupt).items).toEqual([])
  })
})
