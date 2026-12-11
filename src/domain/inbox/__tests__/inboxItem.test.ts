import { describe, expect, test } from 'bun:test'
import type { MovementDraft } from '../../chat/types'
import {
  countUnseenInboxItems,
  createInboxItem,
  findInboxDuplicate,
  INBOX_MAX_AGE_DAYS,
  INBOX_MAX_ITEMS,
  type InboxItem,
  type InboxStatus,
  isOpenInboxItem,
  isUnseenInboxItem,
  latestUnseenInboxItem,
  mergeInboxItems,
  previewFor,
  pruneInboxItems,
} from '../inboxItem'
import { analyzeMessage } from '../pipeline'
import type { EngineResult, MessageEnvelope, TransactionObservation } from '../types'

type AcceptedResult = Extract<EngineResult, { status: 'accepted' }>
type ReviewResult = Extract<EngineResult, { status: 'review' }>
type RejectedResult = Extract<EngineResult, { status: 'rejected' }>

const NOW = '2026-12-05T12:00:00.000Z'
const RECEIVED_AT = '2026-12-05T12:00:00-05:00'
const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
const MAX_AGE_MS = INBOX_MAX_AGE_DAYS * DAY_MS
const SOFT_WINDOW_MS = 30 * MINUTE_MS

function isoAgo(ms: number): string {
  return new Date(Date.parse(NOW) - ms).toISOString()
}

function envelope(overrides: Partial<MessageEnvelope> = {}): MessageEnvelope {
  return {
    id: 'message-1',
    source: 'notification',
    body: 'Bancolombia: Compraste COP3.200,00 en NOVAVENTA con tu T.Cred *1234, el 02/09/2026 a las 17:47.',
    receivedAtISO: RECEIVED_AT,
    ...overrides,
  }
}

function observation(overrides: Partial<TransactionObservation> = {}): TransactionObservation {
  return {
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
    ...overrides,
  }
}

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    title: 'NOVAVENTA',
    amount: 3200,
    frequency: 'once',
    startDateISO: '2026-09-02',
    category: '',
    pocketId: 'operating',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function acceptedResult(overrides: Partial<AcceptedResult> = {}): AcceptedResult {
  return {
    status: 'accepted',
    observation: observation(),
    draft: draft(),
    confidence: 0.9,
    identity: {
      strongKey: 'bancolombia:ref:ABC',
      softKey: 'bancolombia:purchase:3200:1234::2026-09-02',
    },
    ...overrides,
  }
}

function reviewResult(overrides: Partial<ReviewResult> = {}): ReviewResult {
  return {
    status: 'review',
    reason: 'low_confidence',
    confidence: 0.5,
    ...overrides,
  }
}

function makeItem(overrides: Partial<InboxItem> = {}): InboxItem {
  const result = overrides.result ?? acceptedResult()
  const identity = result.status === 'rejected' ? undefined : result.identity
  return {
    id: 'item-1',
    createdAtISO: NOW,
    source: 'notification',
    rawPreview: 'Bancolombia: compra',
    rawBody: 'Bancolombia: compra',
    result,
    status:
      result.status === 'accepted' ? 'pending' : result.status === 'review' ? 'review' : 'ignored',
    ...(identity?.strongKey !== undefined ? { strongKey: identity.strongKey } : {}),
    ...(identity?.softKey !== undefined ? { softKey: identity.softKey } : {}),
    ...overrides,
  }
}

function candidateItem(overrides: Partial<InboxItem> = {}): InboxItem {
  return makeItem({ id: 'candidate', createdAtISO: NOW, ...overrides })
}

function openItem(id: string, createdAtISO: string, status: InboxStatus = 'pending'): InboxItem {
  return makeItem({
    id,
    createdAtISO,
    status,
    result: status === 'review' ? reviewResult() : acceptedResult(),
  })
}

function resolvedItem(
  id: string,
  createdAtISO: string,
  resolvedAtISO: string | undefined,
  status: InboxStatus = 'registered',
): InboxItem {
  return makeItem({ id, createdAtISO, resolvedAtISO, status })
}

describe('previewFor', () => {
  test('collapses whitespace and trims the body', () => {
    expect(previewFor('  Bancolombia:  Compraste\n\tCOP3.200,00   en NOVAVENTA  ')).toBe(
      'Bancolombia: Compraste COP3.200,00 en NOVAVENTA',
    )
    expect(previewFor('   ')).toBe('')
    expect(previewFor('')).toBe('')
  })

  test('keeps a preview of exactly 140 characters intact', () => {
    const body = 'a'.repeat(140)
    expect(previewFor(body)).toBe(body)
  })

  test('truncates longer bodies to 140 characters including the ellipsis', () => {
    const preview = previewFor('a'.repeat(141))
    expect(preview).toBe(`${'a'.repeat(139)}…`)
    expect(preview).toHaveLength(140)
    expect(preview.endsWith('…')).toBe(true)
  })

  test('truncates after collapsing whitespace', () => {
    const body = `  ${'b'.repeat(100)} \n ${'c'.repeat(100)}  `
    expect(previewFor(body)).toBe(`${'b'.repeat(100)} ${'c'.repeat(38)}…`)
  })
})

describe('createInboxItem', () => {
  test('returns null for rejected engine results', () => {
    const rejected: RejectedResult = { status: 'rejected', reason: 'otp', confidence: 0.95 }
    expect(createInboxItem(envelope(), rejected, NOW)).toBeNull()
  })

  test('maps an accepted analysis to a pending item and copies identity keys', () => {
    const source = envelope({
      id: 'accepted-1',
      issuerHint: 'Bancolombia',
      title: 'Bancolombia',
    })
    const result = analyzeMessage(source, { todayISO: '2026-12-05' })
    if (result.status !== 'accepted') {
      throw new Error(`Expected accepted, received ${result.status}`)
    }

    const item = createInboxItem(source, result, NOW)
    expect(item).not.toBeNull()
    expect(item).toMatchObject({
      id: 'accepted-1',
      createdAtISO: NOW,
      source: 'notification',
      rawBody: source.body,
      status: 'pending',
      result,
    })
    expect(item?.rawPreview).toBe(source.body)
    expect(item?.strongKey).toBe(result.identity.strongKey)
    expect(item?.softKey).toBe(result.identity.softKey)
  })

  test('maps a review result to review status and copies identity keys', () => {
    const identity = { strongKey: 'bancolombia:ref:REVIEW', softKey: 'soft:REVIEW' }
    const result = reviewResult({
      reason: 'external_transfer',
      confidence: 0.55,
      observation: observation({ type: 'transfer_out' }),
      draft: draft({ title: 'Transferencia' }),
      identity,
    })

    const item = createInboxItem(envelope({ id: 'review-1' }), result, NOW)
    expect(item?.status).toBe('review')
    expect(item?.strongKey).toBe(identity.strongKey)
    expect(item?.softKey).toBe(identity.softKey)
    expect(item?.result).toBe(result)
  })

  test('supports review results without identity keys', () => {
    const result = reviewResult({ reason: 'ambiguous_amount' })
    const item = createInboxItem(envelope({ id: 'review-no-keys' }), result, NOW)

    expect(item?.status).toBe('review')
    expect(item?.strongKey).toBeUndefined()
    expect(item?.softKey).toBeUndefined()
  })

  test('keeps the complete raw body while truncating only the preview', () => {
    const body = `  ${'d'.repeat(200)}  `
    const item = createInboxItem(envelope({ body }), acceptedResult(), NOW)

    expect(item?.rawBody).toBe(body)
    expect(item?.rawPreview).toHaveLength(140)
    expect(item?.rawPreview.endsWith('…')).toBe(true)
  })
})

describe('findInboxDuplicate', () => {
  test('matches an exact strong key regardless of age or resolution', () => {
    const existing = makeItem({
      id: 'existing-strong',
      createdAtISO: isoAgo(90 * DAY_MS),
      status: 'registered',
      resolvedAtISO: isoAgo(60 * DAY_MS),
      result: acceptedResult({
        identity: { strongKey: 'ref:123', softKey: 'soft:old' },
      }),
    })
    const incoming = candidateItem({ strongKey: 'ref:123', softKey: 'soft:new' })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'strong',
    })
  })

  test('does not match when both keys differ and the movement is different', () => {
    const existing = makeItem({ strongKey: 'ref:1', softKey: 'soft:1' })
    const incoming = candidateItem({
      strongKey: 'ref:2',
      softKey: 'soft:2',
      result: acceptedResult({
        observation: observation({ amount: 5000 }),
        identity: { strongKey: 'ref:2', softKey: 'soft:2' },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('matches a soft key within 30 minutes', () => {
    const existing = makeItem({
      id: 'existing-soft',
      createdAtISO: isoAgo(29 * MINUTE_MS),
      status: 'pending',
      strongKey: 'ref:existing',
      softKey: 'soft:same',
    })
    const incoming = candidateItem({ strongKey: 'ref:new', softKey: 'soft:same' })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('treats exactly 30 minutes as inside the soft window and one millisecond later as outside', () => {
    const incoming = candidateItem({ strongKey: undefined, softKey: 'soft:same' })
    const atBoundary = makeItem({
      id: 'at-boundary',
      createdAtISO: isoAgo(SOFT_WINDOW_MS),
      strongKey: undefined,
      softKey: 'soft:same',
    })
    const tooOld = makeItem({
      id: 'too-old',
      createdAtISO: isoAgo(SOFT_WINDOW_MS + 1),
      strongKey: undefined,
      softKey: 'soft:same',
    })

    expect(findInboxDuplicate([atBoundary], incoming, NOW)).toEqual({
      item: atBoundary,
      kind: 'soft',
    })
    expect(findInboxDuplicate([tooOld], incoming, NOW)).toBeNull()
  })

  test('does not revive a resolved item through its soft key', () => {
    const incoming = candidateItem({ strongKey: undefined, softKey: 'soft:same' })

    for (const status of ['registered', 'ignored', 'duplicate'] as const) {
      const existing = makeItem({
        id: `resolved-${status}`,
        createdAtISO: isoAgo(5 * MINUTE_MS),
        resolvedAtISO: isoAgo(4 * MINUTE_MS),
        status,
        strongKey: undefined,
        softKey: 'soft:same',
      })

      expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
    }
  })

  test('does not match a soft key older than the window', () => {
    const existing = makeItem({
      createdAtISO: isoAgo(31 * MINUTE_MS),
      strongKey: undefined,
      softKey: 'soft:same',
    })
    const incoming = candidateItem({ strongKey: undefined, softKey: 'soft:same' })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('falls back to the soft key when no strong key matches', () => {
    const existing = makeItem({
      createdAtISO: isoAgo(10 * MINUTE_MS),
      strongKey: 'ref:existing',
      softKey: 'soft:same',
    })
    const incoming = candidateItem({ strongKey: 'ref:new', softKey: 'soft:same' })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('prefers a strong match over an open soft match', () => {
    const soft = makeItem({
      id: 'soft-match',
      createdAtISO: isoAgo(MINUTE_MS),
      strongKey: 'ref:soft',
      softKey: 'soft:same',
    })
    const strong = makeItem({
      id: 'strong-match',
      createdAtISO: isoAgo(60 * DAY_MS),
      status: 'registered',
      resolvedAtISO: isoAgo(59 * DAY_MS),
      strongKey: 'ref:strong',
      softKey: 'soft:other',
    })
    const incoming = candidateItem({ strongKey: 'ref:strong', softKey: 'soft:same' })

    expect(findInboxDuplicate([soft, strong], incoming, NOW)).toEqual({
      item: strong,
      kind: 'strong',
    })
  })

  test('returns null when the candidate has no identity keys', () => {
    const existing = makeItem({ strongKey: 'ref:existing', softKey: 'soft:same' })

    expect(
      findInboxDuplicate(
        [existing],
        candidateItem({ strongKey: undefined, softKey: undefined }),
        NOW,
      ),
    ).toBeNull()
  })
})

describe('cross-issuer duplicates', () => {
  test('merges a generic candidate into an open bank item with the same soft body', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'generic' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('merges a Google Wallet candidate into an open bank item for the same purchase', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'google_wallet' }),
        identity: {
          strongKey: 'google_wallet:purchase:3200:1234::2026-09-02:NOVAVENTA',
          softKey: 'google_wallet:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('does not merge two different bank issuers', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'nequi' }),
        identity: {
          strongKey: 'nequi:ref:NEQUI',
          softKey: 'nequi:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('does not merge across issuers outside the 30 minute window', () => {
    const laterISO = new Date(Date.parse(NOW) + 31 * MINUTE_MS).toISOString()
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: NOW,
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      createdAtISO: laterISO,
      result: acceptedResult({
        observation: observation({ issuerId: 'generic' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, laterISO)).toBeNull()
  })

  test('does not revive a resolved bank item through a generic candidate', () => {
    const existing = makeItem({
      id: 'existing-registered',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'registered',
      resolvedAtISO: isoAgo(4 * MINUTE_MS),
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'generic' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('ignores a candidate without an observation even when its soft key matches', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      status: 'review',
      result: reviewResult({
        reason: 'low_confidence',
        confidence: 0.5,
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })
})

describe('loose duplicates across capture sources', () => {
  function observationWithoutAccount(
    overrides: Partial<TransactionObservation> = {},
  ): TransactionObservation {
    const { accountLast4: _accountLast4, ...rest } = observation(overrides)
    return rest
  }

  test('merges when only the bank notification carries the card digits', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observationWithoutAccount(),
        identity: {
          strongKey: 'bancolombia:purchase:3200::::2026-09-02',
          softKey: 'bancolombia:purchase:3200:::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('merges when the generic candidate is the later capture', () => {
    const existing = makeItem({
      id: 'existing-sms',
      createdAtISO: NOW,
      status: 'pending',
      result: acceptedResult({
        observation: observationWithoutAccount({ issuerId: 'generic' }),
        identity: {
          strongKey: 'generic:purchase:3200:::2026-09-02',
          softKey: 'generic:purchase:3200:::2026-09-02',
        },
      }),
    })
    const incoming = candidateItem({
      createdAtISO: new Date(Date.parse(NOW) + 2 * MINUTE_MS).toISOString(),
      result: acceptedResult(),
    })

    expect(findInboxDuplicate([existing], incoming, incoming.createdAtISO)).toEqual({
      item: existing,
      kind: 'soft',
    })
  })

  test('does not merge two different merchants with the same amount', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'generic', merchant: 'CARULLA' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('does not merge two different counterparty accounts', () => {
    const existing = makeItem({
      id: 'existing-bancolombia',
      createdAtISO: isoAgo(5 * MINUTE_MS),
      status: 'pending',
      result: acceptedResult({
        observation: observation({ counterpartyAccount: '111111' }),
      }),
    })
    const incoming = candidateItem({
      result: acceptedResult({
        observation: observation({ issuerId: 'generic', counterpartyAccount: '222222' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234:222222:2026-09-02',
        },
      }),
    })

    expect(findInboxDuplicate([existing], incoming, NOW)).toBeNull()
  })

  test('merges a real bank notification with the same SMS that omits the card digits', () => {
    const notification = envelope({ id: 'notification', issuerHint: 'Bancolombia' })
    const sms = envelope({
      id: 'sms',
      issuerHint: 'Mensajes',
      title: '87400',
      body: 'Bancolombia: Compraste COP3.200,00 en NOVAVENTA, el 02/09/2026 a las 17:47.',
    })
    const first = createInboxItem(
      notification,
      analyzeMessage(notification, { todayISO: '2026-12-05' }),
      NOW,
    )
    const second = createInboxItem(sms, analyzeMessage(sms, { todayISO: '2026-12-05' }), NOW)

    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(findInboxDuplicate([first!], second!, NOW)).toEqual({ item: first, kind: 'soft' })
  })
})

describe('mergeInboxItems', () => {
  test('keeps the existing createdAt and prefers the incoming result with higher confidence', () => {
    const existing = makeItem({
      id: 'existing',
      createdAtISO: '2026-12-05T10:00:00.000Z',
      rawBody: 'old body',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.7,
        identity: { strongKey: 'ref:old', softKey: 'soft:old' },
      }),
    })
    const incoming = makeItem({
      id: 'incoming',
      createdAtISO: NOW,
      rawBody: 'new body',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.95,
        identity: { strongKey: 'ref:new', softKey: 'soft:new' },
      }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.id).toBe('incoming')
    expect(merged.result).toBe(incoming.result)
    expect(merged.status).toBe('pending')
    expect(merged.createdAtISO).toBe(existing.createdAtISO)
    expect(merged.rawBody).toBe('new body')
    expect(merged.strongKey).toBe('ref:new')
    expect(merged.softKey).toBe('soft:new')
  })

  test('keeps the bank identity keys when a generic duplicate merges into it', () => {
    const existing = makeItem({
      id: 'existing-bank',
      createdAtISO: NOW,
      status: 'pending',
      result: acceptedResult(),
    })
    const incoming = makeItem({
      id: 'incoming-sms',
      createdAtISO: NOW,
      status: 'pending',
      result: acceptedResult({
        confidence: 0.5,
        observation: observation({ issuerId: 'generic' }),
        identity: {
          strongKey: 'generic:ref:GENERIC',
          softKey: 'generic:purchase:3200:1234::2026-09-02',
        },
      }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.result).toBe(existing.result)
    expect(merged.strongKey).toBe(existing.strongKey)
    expect(merged.softKey).toBe(existing.softKey)
  })

  test('preserves duplicateOf when the incoming item wins', () => {
    const existing = makeItem({
      id: 'existing',
      status: 'pending',
      duplicateOf: { kind: 'receipt', id: 'receipt-1', label: '$45.000 · 04 Dic' },
      result: acceptedResult({ confidence: 0.7 }),
    })
    const incoming = makeItem({
      id: 'incoming',
      status: 'pending',
      result: acceptedResult({ confidence: 0.95 }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.id).toBe('incoming')
    expect(merged.duplicateOf).toEqual({
      kind: 'receipt',
      id: 'receipt-1',
      label: '$45.000 · 04 Dic',
    })
  })

  test('keeps the existing result when its confidence is higher', () => {
    const registration = {
      ruleId: 'rule-1',
      occurrenceKey: 'rule-1:2026-09-02',
      affectsCash: true,
    }
    const existing = makeItem({
      id: 'existing',
      createdAtISO: '2026-12-05T10:00:00.000Z',
      rawBody: 'old body',
      status: 'pending',
      registration,
      result: acceptedResult({
        confidence: 0.9,
        identity: { strongKey: 'ref:old', softKey: 'soft:old' },
      }),
    })
    const incoming = makeItem({
      id: 'incoming',
      rawBody: undefined,
      strongKey: undefined,
      softKey: undefined,
      status: 'review',
      result: reviewResult({ confidence: 0.5 }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.id).toBe('existing')
    expect(merged.result).toBe(existing.result)
    expect(merged.createdAtISO).toBe(existing.createdAtISO)
    expect(merged.rawBody).toBe('old body')
    expect(merged.strongKey).toBe('ref:old')
    expect(merged.softKey).toBe('soft:old')
    expect(merged.registration).toBe(registration)
  })

  test('preserves existing keys and rawBody when the incoming item wins without them', () => {
    const existing = makeItem({
      id: 'existing',
      createdAtISO: '2026-12-05T10:00:00.000Z',
      rawBody: 'old body',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.8,
        identity: { strongKey: 'ref:old', softKey: 'soft:old' },
      }),
    })
    const incoming = makeItem({
      id: 'incoming',
      rawBody: undefined,
      strongKey: undefined,
      softKey: undefined,
      status: 'review',
      result: reviewResult({ confidence: 0.95 }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.result).toBe(incoming.result)
    expect(merged.status).toBe('review')
    expect(merged.createdAtISO).toBe(existing.createdAtISO)
    expect(merged.rawBody).toBe('old body')
    expect(merged.strongKey).toBe('ref:old')
    expect(merged.softKey).toBe('soft:old')
  })

  test('prefers the incoming result when confidence ties', () => {
    const existing = makeItem({
      id: 'existing',
      createdAtISO: '2026-12-05T10:00:00.000Z',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.9,
        identity: { strongKey: 'ref:old', softKey: 'soft:old' },
      }),
    })
    const incoming = makeItem({
      id: 'incoming',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.9,
        identity: { strongKey: 'ref:new', softKey: 'soft:new' },
      }),
    })

    const merged = mergeInboxItems(existing, incoming)
    expect(merged.id).toBe('incoming')
    expect(merged.result).toBe(incoming.result)
    expect(merged.createdAtISO).toBe(existing.createdAtISO)
  })

  test('does not revive a resolved item', () => {
    const incoming = makeItem({
      id: 'incoming',
      status: 'pending',
      result: acceptedResult({
        confidence: 0.99,
        identity: { strongKey: 'ref:new', softKey: 'soft:new' },
      }),
    })

    for (const status of ['registered', 'ignored', 'duplicate'] as const) {
      const existing = makeItem({
        id: `existing-${status}`,
        createdAtISO: '2026-12-05T10:00:00.000Z',
        status,
        resolvedAtISO: '2026-12-05T11:00:00.000Z',
        rawBody: 'already resolved',
        result: acceptedResult({
          confidence: 0.4,
          identity: { strongKey: 'ref:old', softKey: 'soft:old' },
        }),
      })

      const merged = mergeInboxItems(existing, incoming)
      expect(merged).toBe(existing)
      expect(merged.status).toBe(status)
      expect(merged.result).toBe(existing.result)
      expect(merged.rawBody).toBe('already resolved')
      expect(merged.resolvedAtISO).toBe('2026-12-05T11:00:00.000Z')
    }
  })
})

describe('pruneInboxItems', () => {
  test('uses the documented retention limits', () => {
    expect(INBOX_MAX_ITEMS).toBe(200)
    expect(INBOX_MAX_AGE_DAYS).toBe(30)
  })

  test('keeps open items regardless of age', () => {
    const pending = openItem('pending', isoAgo(400 * DAY_MS))
    const review = openItem('review', isoAgo(365 * DAY_MS), 'review')
    const oldResolved = resolvedItem('old-resolved', isoAgo(400 * DAY_MS), isoAgo(MAX_AGE_MS + 1))

    const pruned = pruneInboxItems([pending, review, oldResolved], NOW)
    expect(pruned.map((item) => item.id)).toEqual(['review', 'pending'])
  })

  test('removes resolved items older than 30 days and falls back to createdAt', () => {
    const items = [
      resolvedItem('resolved-boundary', isoAgo(90 * DAY_MS), isoAgo(MAX_AGE_MS)),
      resolvedItem('resolved-too-old', isoAgo(DAY_MS), isoAgo(MAX_AGE_MS + 1)),
      resolvedItem('created-old-resolved-recently', isoAgo(100 * DAY_MS), isoAgo(5 * DAY_MS)),
      resolvedItem('created-recently-resolved-long-ago', isoAgo(DAY_MS), isoAgo(31 * DAY_MS)),
      resolvedItem('no-resolvedAt-too-old', isoAgo(MAX_AGE_MS + 1), undefined),
      resolvedItem('no-resolvedAt-boundary', isoAgo(MAX_AGE_MS), undefined),
    ]

    const ids = pruneInboxItems(items, NOW).map((item) => item.id)
    expect(ids).toContain('resolved-boundary')
    expect(ids).toContain('created-old-resolved-recently')
    expect(ids).toContain('no-resolvedAt-boundary')
    expect(ids).not.toContain('resolved-too-old')
    expect(ids).not.toContain('created-recently-resolved-long-ago')
    expect(ids).not.toContain('no-resolvedAt-too-old')
  })

  test('caps the document at 200 items and keeps open items first', () => {
    const open = Array.from({ length: 5 }, (_, index) =>
      openItem(`open-${index}`, isoAgo((10 + index) * DAY_MS)),
    )
    const resolved = Array.from({ length: 205 }, (_, index) =>
      resolvedItem(`resolved-${index}`, isoAgo(index * MINUTE_MS), isoAgo(index * MINUTE_MS)),
    )

    const pruned = pruneInboxItems([...open, ...resolved], NOW)
    expect(pruned).toHaveLength(INBOX_MAX_ITEMS)
    expect(pruned.slice(0, 5).map((item) => item.id)).toEqual([
      'open-0',
      'open-1',
      'open-2',
      'open-3',
      'open-4',
    ])
    expect(pruned.slice(5).map((item) => item.id)).toEqual(
      Array.from({ length: 195 }, (_, index) => `resolved-${index}`),
    )
  })

  test('applies a custom cap and still prioritizes open items', () => {
    const items = [
      resolvedItem('resolved-new', isoAgo(MINUTE_MS), isoAgo(MINUTE_MS)),
      openItem('pending-old', isoAgo(20 * DAY_MS)),
      openItem('review-new', isoAgo(2 * DAY_MS), 'review'),
      resolvedItem('resolved-old', isoAgo(10 * DAY_MS), isoAgo(9 * DAY_MS)),
    ]

    const pruned = pruneInboxItems(items, NOW, 2)
    expect(pruned.map((item) => item.id)).toEqual(['review-new', 'pending-old'])
  })

  test('caps open items by recency when there are more than the limit', () => {
    const items = [
      openItem('open-oldest', isoAgo(30 * DAY_MS)),
      openItem('open-newest', isoAgo(DAY_MS)),
      openItem('open-middle', isoAgo(10 * DAY_MS)),
    ]

    const pruned = pruneInboxItems(items, NOW, 2)
    expect(pruned.map((item) => item.id)).toEqual(['open-newest', 'open-middle'])
    expect(pruned.every(isOpenInboxItem)).toBe(true)
  })
})

describe('unseen inbox items', () => {
  const seenAt = isoAgo(2 * DAY_MS)

  test('counts every open item as unseen before the first inbox visit', () => {
    const items = [
      openItem('pending', isoAgo(DAY_MS)),
      openItem('review', isoAgo(3 * DAY_MS), 'review'),
      resolvedItem('registered', isoAgo(MINUTE_MS), isoAgo(MINUTE_MS)),
    ]
    expect(countUnseenInboxItems(items, undefined)).toBe(2)
    expect(isUnseenInboxItem(items[2]!, undefined)).toBe(false)
  })

  test('only counts open items created after the seen mark', () => {
    const items = [
      openItem('before', isoAgo(3 * DAY_MS)),
      openItem('at-mark', seenAt),
      openItem('after', isoAgo(DAY_MS)),
      openItem('after-review', isoAgo(MINUTE_MS), 'review'),
    ]
    expect(countUnseenInboxItems(items, seenAt)).toBe(2)
    expect(latestUnseenInboxItem(items, seenAt)?.id).toBe('after-review')
  })

  test('returns null when nothing is unseen', () => {
    const items = [openItem('before', isoAgo(3 * DAY_MS))]
    expect(latestUnseenInboxItem(items, seenAt)).toBeNull()
    expect(countUnseenInboxItems([], undefined)).toBe(0)
  })
});
