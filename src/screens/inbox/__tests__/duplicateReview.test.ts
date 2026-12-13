import { expect, test } from 'bun:test'
import type { MovementRecord } from '../../../state/movementRegistry'
import { matchesReviewedDuplicate } from '../duplicateReview'

const record: MovementRecord = {
  sourceKind: 'inbox',
  sourceId: 'sms-1',
  recordedAtISO: '2026-12-13T14:20:00.000Z',
  amount: -1250000,
  occurredAtISO: '2026-12-13',
  partyKey: 'tienda',
}

test('a duplicate must have been shown before the user can override it', () => {
  expect(matchesReviewedDuplicate(record, null)).toBe(false)
  expect(matchesReviewedDuplicate(record, { ...record })).toBe(true)
})

test('a different match or a re-registered payment needs its own review', () => {
  for (const changed of [
    { sourceKind: 'receipt' as const },
    { sourceId: 'sms-2' },
    { recordedAtISO: '2026-12-13T14:21:00.000Z' },
    { amount: 1250000 },
    { occurredAtISO: '2026-12-12' },
  ]) {
    expect(matchesReviewedDuplicate({ ...record, ...changed }, record)).toBe(false)
  }
})
