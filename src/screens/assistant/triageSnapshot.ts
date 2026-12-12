import type { AnswerTriageRow, TriageSnapshot } from '../../domain/chat/query/types'
import { isValidISODate } from '../../domain/inbox/dates'
import { type InboxItem, isOpenInboxItem } from '../../domain/inbox/inboxItem'
import { isOpenReceipt, type ReceiptItem } from '../../storage/receiptRepository'
import { issuerLabel } from '../inbox/bankCopy'

/** Only sum amounts actually shown, never the hidden tail or an unknown amount. */
export function visibleInboxTotal(rows: readonly AnswerTriageRow[]): number | undefined {
  let total: number | undefined
  for (const row of rows) {
    if (row.currency && row.currency !== 'COP') continue
    if (row.amount !== undefined && Number.isFinite(row.amount)) total = (total ?? 0) + row.amount
  }
  return total
}

function datePart(iso: string | undefined, fallbackISO: string): string {
  const day = typeof iso === 'string' ? iso.slice(0, 10) : ''
  if (isValidISODate(day)) return day
  const fallback = fallbackISO.slice(0, 10)
  return isValidISODate(fallback) ? fallback : ''
}

function shortTitle(title: string, fallback: string): string {
  const compact = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : ''
  if (!compact) return fallback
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
    (observation ? issuerLabel(observation.issuerId) : item.rawPreview)
  return {
    id: item.id,
    title: shortTitle(title, 'Mensaje'),
    ...(observation?.currency ? { currency: observation.currency } : {}),
    ...(observation && Number.isFinite(observation.amount) ? { amount: observation.amount } : {}),
    dateISO: datePart(observation?.occurredAtISO, item.createdAtISO),
    status: item.status,
    ...(item.duplicateOf ? { possibleDuplicate: true } : {}),
  }
}

function receiptRow(item: ReceiptItem): AnswerTriageRow {
  const observation =
    item.analysis && item.analysis.status !== 'rejected' ? item.analysis.observation : undefined
  const draft =
    item.analysis && item.analysis.status !== 'rejected' ? item.analysis.draft : undefined
  const title = observation?.merchant || draft?.title || observation?.category || 'Comprobante'
  const amount = observation?.amount ?? draft?.amount
  const confidence = item.analysis?.confidence
  const thumbnailFileName = item.thumbnailFileNames[0]
  return {
    id: item.id,
    title: shortTitle(title, 'Comprobante'),
    ...(observation?.currency ? { currency: observation.currency } : {}),
    ...(Number.isFinite(amount) ? { amount } : {}),
    ...(thumbnailFileName ? { thumbnailFileName } : {}),
    ...(typeof confidence === 'number' && confidence >= 0 && confidence <= 1 ? { confidence } : {}),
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
    rows.map((row) => [
      row.id,
      row.status,
      row.amount ?? null,
      row.dateISO,
      row.title,
      row.thumbnailFileName,
      row.confidence,
      row.possibleDuplicate,
      row.currency,
    ])
  return JSON.stringify([
    snapshot.inboxLoaded,
    snapshot.receiptsLoaded,
    tuples(snapshot.inbox),
    tuples(snapshot.receipts),
  ])
}
