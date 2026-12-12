import { describe, expect, test } from 'bun:test'
import {
  createDefaultInboxSettings,
  DEFAULT_INBOX_SETTINGS,
  INBOX_SCHEMA_VERSION,
  type InboxItem,
  type InboxSettings,
} from '../../domain/inbox/inboxItem'
import type { EngineResult } from '../../domain/inbox/types'
import {
  emptyInboxDocument,
  INBOX_KEY,
  type InboxDocument,
  loadInboxDocument,
  saveInboxDocument,
} from '../inboxRepository'
import { createMemoryStore } from '../kv'

type AcceptedResult = Extract<EngineResult, { status: 'accepted' }>
type ReviewResult = Extract<EngineResult, { status: 'review' }>

const NOW = '2026-12-05T12:00:00.000Z'

function acceptedResult(): AcceptedResult {
  return {
    status: 'accepted',
    observation: {
      issuerId: 'bancolombia',
      type: 'purchase',
      direction: 'expense',
      amount: 3200,
      currency: 'COP',
      occurredAtISO: '2026-09-02',
      dateSource: 'message',
      merchant: 'NOVAVENTA',
      accountLast4: '1234',
      isInstallment: false,
      confidence: 0.9,
      evidence: { amount: { start: 0, end: 10 } },
      warnings: [],
    },
    draft: {
      kind: 'expense',
      title: 'NOVAVENTA',
      amount: 3200,
      frequency: 'once',
      startDateISO: '2026-09-02',
      category: '',
      pocketId: 'operating',
      provenance: {},
      ambiguousAmount: false,
    },
    confidence: 0.9,
    identity: {
      strongKey: 'bancolombia:ref:ABC',
      softKey: 'bancolombia:purchase:3200:1234::2026-09-02',
    },
  }
}

function reviewResult(): ReviewResult {
  return { status: 'review', reason: 'ambiguous_amount', confidence: 0.5 }
}

function item(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: 'item-1',
    createdAtISO: NOW,
    source: 'notification',
    rawPreview: 'Bancolombia: compra',
    rawBody: 'Bancolombia: compra',
    result: acceptedResult(),
    status: 'pending',
    strongKey: 'bancolombia:ref:ABC',
    softKey: 'bancolombia:purchase:3200:1234::2026-09-02',
    ...overrides,
  }
}

describe('inboxRepository', () => {
  test('loads an empty document when the key is absent', () => {
    const store = createMemoryStore()

    expect(loadInboxDocument(store)).toEqual(emptyInboxDocument())
    expect(loadInboxDocument(store)).toEqual({
      schemaVersion: 1,
      items: [],
      settings: {
        captureEnabled: false,
        allowedPackages: [],
        smsCaptureEnabled: false,
        promptOnCapture: true,
      },
    })
  })

  test('round-trips items, registrations and settings through createMemoryStore', () => {
    const store = createMemoryStore()
    const pending = item()

    const review = item({ id: 'review-1', status: 'review', result: reviewResult() })
    delete review.strongKey
    delete review.softKey
    delete review.rawBody

    const registered = item({
      id: 'registered-1',
      status: 'registered',
      resolvedAtISO: NOW,
      registration: {
        ruleId: 'rule-1',
        occurrenceKey: 'rule-1:2026-09-02',
        effectiveDateISO: '2026-09-02',
        affectsCash: false,
      },
    })
    delete registered.rawBody

    const document: InboxDocument = {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: [pending, review, registered],
      settings: {
        captureEnabled: true,
        allowedPackages: ['com.bancolombia.app', 'com.nequi.MobileApp'],
        smsCaptureEnabled: true,
        promptOnCapture: true,
      },
    }

    saveInboxDocument(store, document)
    expect(loadInboxDocument(store)).toEqual(document)
    const raw = JSON.parse(store.getString(INBOX_KEY)!) as { schemaVersion: number }
    expect(raw.schemaVersion).toBe(INBOX_SCHEMA_VERSION)
  })

  test('always writes the current schema version when saving', () => {
    const store = createMemoryStore()
    const stale = { ...emptyInboxDocument(), schemaVersion: 99 } as unknown as InboxDocument

    saveInboxDocument(store, stale)

    const raw = JSON.parse(store.getString(INBOX_KEY)!) as {
      schemaVersion: number
      items: unknown[]
    }
    expect(raw.schemaVersion).toBe(INBOX_SCHEMA_VERSION)
    expect(raw.items).toEqual([])
    expect(loadInboxDocument(store)).toEqual(emptyInboxDocument())
  })

  test('returns an empty document for malformed JSON', () => {
    for (const raw of ['{not json', '', 'null', '[]', '42', '"text"', 'true']) {
      const store = createMemoryStore({ [INBOX_KEY]: raw })
      expect(loadInboxDocument(store)).toEqual(emptyInboxDocument())
    }
  })

  test('returns an empty document when schemaVersion is missing or different', () => {
    for (const schemaVersion of [undefined, 0, 2, '1', null, true]) {
      const store = createMemoryStore({
        [INBOX_KEY]: JSON.stringify({
          schemaVersion,
          items: [item()],
          settings: { captureEnabled: true, allowedPackages: ['com.example'] },
        }),
      })

      expect(loadInboxDocument(store)).toEqual(emptyInboxDocument())
    }
  })

  test('returns an empty document when items is not an array', () => {
    for (const items of [{}, 'items', 42, null]) {
      const store = createMemoryStore({
        [INBOX_KEY]: JSON.stringify({
          schemaVersion: INBOX_SCHEMA_VERSION,
          items,
          settings: { captureEnabled: true, allowedPackages: ['com.example'] },
        }),
      })

      expect(loadInboxDocument(store)).toEqual(emptyInboxDocument())
    }
  })

  test('discards invalid items but keeps valid ones in order', () => {
    const invalids: unknown[] = [
      null,
      'not an item',
      {},
      { ...item(), id: 42 },
      { ...item(), createdAtISO: 42 },
      { ...item(), source: 'sms' },
      { ...item(), rawPreview: 42 },
      { ...item(), status: 'done' },
      { ...item(), result: null },
      { ...item(), result: 'accepted' },
      { ...item(), result: { status: 'unknown' } },
      { ...item(), result: {} },
    ]
    const validPending = item({ id: 'valid-pending' })
    const validReview = item({ id: 'valid-review', status: 'review', result: reviewResult() })

    const store = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [invalids[0], validPending, ...invalids.slice(1), validReview],
        settings: { captureEnabled: true, allowedPackages: ['com.bancolombia.app'] },
      }),
    })

    const loaded = loadInboxDocument(store)
    expect(loaded.items.map((entry) => entry.id)).toEqual(['valid-pending', 'valid-review'])
    expect(loaded.items[0]).toEqual(validPending)
    expect(loaded.items[1]).toEqual(validReview)
    expect(loaded.settings).toEqual({
      captureEnabled: true,
      allowedPackages: ['com.bancolombia.app'],
      smsCaptureEnabled: false,
      promptOnCapture: true,
    })
  })

  test('normalizes settings and drops non-string packages', () => {
    const store = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [],
        settings: {
          captureEnabled: 'true',
          allowedPackages: ['com.bancolombia.app', 7, null, 'com.nequi.MobileApp', {}],
          smsCaptureEnabled: 'yes',
          extra: 'ignored',
        },
      }),
    })

    expect(loadInboxDocument(store).settings).toEqual({
      captureEnabled: false,
      allowedPackages: ['com.bancolombia.app', 'com.nequi.MobileApp'],
      smsCaptureEnabled: false,
      promptOnCapture: true,
    })
  })

  test('falls back to default settings when the stored value is missing or not an object', () => {
    for (const settings of [undefined, null, 'invalid', 42, []]) {
      const store = createMemoryStore({
        [INBOX_KEY]: JSON.stringify({
          schemaVersion: INBOX_SCHEMA_VERSION,
          items: [],
          ...(settings === undefined ? {} : { settings }),
        }),
      })

      expect(loadInboxDocument(store).settings).toEqual(DEFAULT_INBOX_SETTINGS)
    }
  })

  test('returns independent settings arrays instead of sharing DEFAULT_INBOX_SETTINGS', () => {
    const originalPackages = [...DEFAULT_INBOX_SETTINGS.allowedPackages]
    const sharedPaths: string[] = []

    function probe(label: string, settings: InboxSettings): void {
      const before = [...DEFAULT_INBOX_SETTINGS.allowedPackages]
      settings.allowedPackages.push(`com.example.${label}`)
      if (DEFAULT_INBOX_SETTINGS.allowedPackages.length !== before.length) {
        sharedPaths.push(label)
      }
      DEFAULT_INBOX_SETTINGS.allowedPackages.splice(
        0,
        DEFAULT_INBOX_SETTINGS.allowedPackages.length,
        ...before,
      )
    }

    try {
      probe('empty-document', emptyInboxDocument().settings)
      probe('empty-store', loadInboxDocument(createMemoryStore()).settings)
      probe(
        'invalid-stored-settings',
        loadInboxDocument(
          createMemoryStore({
            [INBOX_KEY]: JSON.stringify({
              schemaVersion: INBOX_SCHEMA_VERSION,
              items: [],
              settings: null,
            }),
          }),
        ).settings,
      )
      expect(sharedPaths).toEqual([])
    } finally {
      DEFAULT_INBOX_SETTINGS.allowedPackages.splice(
        0,
        DEFAULT_INBOX_SETTINGS.allowedPackages.length,
        ...originalPackages,
      )
    }
  })

  test('round-trips a duplicate marker and keeps legacy items working', () => {
    const store = createMemoryStore()
    const legacy = item({ id: 'legacy-1' })
    const flagged = item({
      id: 'flagged-1',
      duplicateOf: {
        kind: 'receipt',
        id: 'receipt-1',
        label: '$45.000 · 04 Dic',
      },
    })

    saveInboxDocument(store, {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: [legacy, flagged],
      settings: createDefaultInboxSettings(),
    })

    const loaded = loadInboxDocument(store)
    expect(loaded.items[0]).toEqual(legacy)
    expect(loaded.items[1]).toEqual(flagged)
    expect(loaded.items[1].duplicateOf).toEqual({
      kind: 'receipt',
      id: 'receipt-1',
      label: '$45.000 · 04 Dic',
    })
  })

  test('drops malformed duplicate markers without discarding the item', () => {
    const store = createMemoryStore()
    const invalidKinds = ['ledger', 'strong', '', 42, null]
    const items = invalidKinds.map((kind, index) =>
      item({
        id: `invalid-${index}`,
        duplicateOf: { kind } as unknown as InboxItem['duplicateOf'],
      }),
    )
    const emptyFields = item({
      id: 'empty-fields',
      duplicateOf: { kind: 'inbox', id: '', label: '' },
    })

    saveInboxDocument(store, {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: [...items, emptyFields],
      settings: createDefaultInboxSettings(),
    })

    const loaded = loadInboxDocument(store)
    expect(loaded.items.map((entry) => entry.id)).toEqual([
      ...invalidKinds.map((_, index) => `invalid-${index}`),
      'empty-fields',
    ])
    for (const entry of loaded.items.slice(0, invalidKinds.length)) {
      expect(entry.duplicateOf).toBeUndefined()
    }
    expect(loaded.items.at(-1)?.duplicateOf).toEqual({ kind: 'inbox' })
  })

  test('normalizes settings even when every item is invalid', () => {
    const store = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [null, {}],
        settings: { captureEnabled: true, allowedPackages: ['com.bancolombia.app', 7] },
      }),
    })

    const loaded = loadInboxDocument(store)
    expect(loaded.items).toEqual([])
    expect(loaded.settings).toEqual({
      captureEnabled: true,
      allowedPackages: ['com.bancolombia.app'],
      smsCaptureEnabled: false,
      promptOnCapture: true,
    })
  })

  test('round-trips the last-seen mark and tolerates legacy documents without it', () => {
    const store = createMemoryStore()
    saveInboxDocument(store, {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: [],
      settings: createDefaultInboxSettings(),
      lastSeenAtISO: '2026-12-05T12:00:00.000Z',
    })
    expect(loadInboxDocument(store).lastSeenAtISO).toBe('2026-12-05T12:00:00.000Z')

    const legacy = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [],
        settings: createDefaultInboxSettings(),
      }),
    })
    expect(loadInboxDocument(legacy).lastSeenAtISO).toBeUndefined()

    const blank = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [],
        settings: createDefaultInboxSettings(),
        lastSeenAtISO: '',
      }),
    })
    expect(loadInboxDocument(blank).lastSeenAtISO).toBeUndefined()

    const garbage = createMemoryStore({
      [INBOX_KEY]: JSON.stringify({
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: [],
        settings: createDefaultInboxSettings(),
        lastSeenAtISO: 'not-a-date',
      }),
    })
    expect(loadInboxDocument(garbage).lastSeenAtISO).toBeUndefined()
  })
})
