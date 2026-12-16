import type { InboxItem } from '../domain/inbox/inboxItem'

/** Short-lived snapshot; never persist the body of an ignored message. */
export interface IgnoredInboxSnapshot {
  rawBody?: string
  status: 'pending' | 'review'
  resolvedAtISO: string
}

/** Restore only the ignore operation that produced this snapshot. */
export function restoreIgnoredInboxItem(
  item: InboxItem,
  snapshot: IgnoredInboxSnapshot | undefined,
): InboxItem | undefined {
  if (!snapshot || item.status !== 'ignored' || snapshot.resolvedAtISO !== item.resolvedAtISO) {
    return undefined
  }
  return {
    ...item,
    status: snapshot.status,
    rawBody: snapshot.rawBody,
    resolvedAtISO: undefined,
    error: undefined,
    registration: undefined,
  }
}
