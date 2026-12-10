import type { AnswerTriageRow, TriageSnapshot } from '../../domain/chat/query/types'
import { isOpenInboxItem, type InboxItem } from '../../domain/inbox/inboxItem'
import { isOpenReceipt, type ReceiptItem } from '../../storage/receiptRepository'

function datePart(iso: string | undefined, fallbackISO: string): string {
  const value = iso ?? fallbackISO
  return value.length >= 10 ? value.slice(0, 10) : value
}

function shortTitle(title: string): string {
  const compact = title.replace(/\s+/g, ' ').trim()
  return compact.length > 48 ? `${compact.slice(0, 47)}…` : compact
}

function inboxRow(item: InboxItem): AnswerTriageRow {
  const observation =
    item.result.status === 'accepted' || item.result.status === 'review'
      ? item.result.observation
      : undefined
  const title =
    observation?.merchant ??
    observation?.payer ??
    observation?.location ??
    observation?.concept ??
    observation?.issuerId ??
    item.rawPreview
  return {
    id: item.id,
    title: shortTitle(title || 'Mensaje'),
    ...(observation ? { amount: observation.amount } : {}),
    dateISO: datePart(observation?.occurredAtISO, item.createdAtISO),
    status: item.status,
  }
}

function receiptRow(item: ReceiptItem): AnswerTriageRow {
  const observation =
    item.analysis && item.analysis.status !== 'rejected' ? item.analysis.observation : undefined
  const title = observation?.merchant ?? observation?.category ?? 'Comprobante'
  return {
    id: item.id,
    title: shortTitle(title),
    ...(observation?.amount !== undefined ? { amount: observation.amount } : {}),
    dateISO: datePart(observation?.occurredAtISO, item.createdAtISO),
    status: item.status,
  }
}

/** Maps the live inbox/receipt stores to the pure snapshot the query engine reads. */
export function buildTriageSnapshot(input: {
  inboxLoaded: boolean
  inboxItems: readonly InboxItem[]
  receiptsLoaded: boolean
  receiptItems: readonly ReceiptItem[]
}): TriageSnapshot {
  const byNewest = (a: { dateISO: string }, b: { dateISO: string }): number =>
    a.dateISO < b.dateISO ? 1 : a.dateISO > b.dateISO ? -1 : 0
  return {
    inboxLoaded: input.inboxLoaded,
    receiptsLoaded: input.receiptsLoaded,
    inbox: input.inboxItems.filter(isOpenInboxItem).map(inboxRow).sort(byNewest),
    receipts: input.receiptItems.filter(isOpenReceipt).map(receiptRow).sort(byNewest),
  }
}

/**
 * Identity of the pending-triage content an answer was computed from. Any
 * confirm/ignore/new item changes it, so frozen triage answers go stale and
 * offer the same refresh as money answers.
 */
export function triageRevisionOf(snapshot: TriageSnapshot): string {
  const tuples = (rows: readonly AnswerTriageRow[]): unknown[] =>
    rows.map((row) => [row.id, row.status, row.amount ?? null, row.dateISO, row.title])
  return JSON.stringify([
    snapshot.inboxLoaded,
    snapshot.receiptsLoaded,
    tuples(snapshot.inbox),
    tuples(snapshot.receipts),
  ])
}
