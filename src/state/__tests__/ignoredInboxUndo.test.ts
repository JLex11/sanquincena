import { expect, test } from 'bun:test'
import type { InboxItem } from '../../domain/inbox/inboxItem'
import { restoreIgnoredInboxItem } from '../ignoredInboxUndo'

const ignored: InboxItem = {
  id: 'sms-1',
  createdAtISO: '2026-12-16T10:00:00.000Z',
  source: 'notification',
  rawPreview: 'Mensaje bancario',
  result: { status: 'rejected', reason: 'not_transaction', confidence: 0 },
  status: 'ignored',
  resolvedAtISO: '2026-12-16T10:01:00.000Z',
}
const snapshot = {
  status: 'review' as const,
  rawBody: 'Mensaje bancario completo',
  resolvedAtISO: '2026-12-16T10:01:00.000Z',
}

test('restaura el estado y el contenido original de un mensaje ignorado', () => {
  const restored = restoreIgnoredInboxItem(ignored, snapshot)
  expect(restored?.status).toBe('review')
  expect(restored?.rawBody).toBe(snapshot.rawBody)
  expect(restored?.resolvedAtISO).toBeUndefined()
  expect(ignored.rawBody).toBeUndefined()
})

test('no restaura sin snapshot ni pisa un cambio posterior o un registro', () => {
  expect(restoreIgnoredInboxItem(ignored, undefined)).toBeUndefined()
  expect(restoreIgnoredInboxItem({ ...ignored, resolvedAtISO: 'otro' }, snapshot)).toBeUndefined()
  expect(restoreIgnoredInboxItem({ ...ignored, status: 'registered' }, snapshot)).toBeUndefined()
})
