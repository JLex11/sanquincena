import { ledgerEntriesInRange, ledgerPrimaryPocketId, reversedLedgerIds } from '../../domain/ledger'
import { isValidISODate } from '../../domain/recurrence/cadence'
import type { FinancialState, LedgerEntry, TimelineEvent } from '../../domain/types'

const prefix = 'timeline-ledger:'

/** Only recorded rows have an effective date. The original projection
 * still uses scheduled dates for overdue and upcoming movements. */
export type CalendarEvent = TimelineEvent & { estimatedDate?: boolean }

export function isLedgerRow(key: string) {
  return key.startsWith(prefix)
}

export function timelineLedgerEntry(state: FinancialState, key: string): LedgerEntry | undefined {
  if (!isLedgerRow(key)) return
  const id = key.slice(prefix.length)
  if (reversedLedgerIds(state).has(id)) return
  const entry = state.ledger?.find((row) => row.id === id)
  if (!entry || entry.reversesId || entry.kind.endsWith('_reversal')) return
  return ledgerEntriesInRange(state, entry.effectiveDateISO, entry.effectiveDateISO).find(
    (row) => row.id === id,
  )
}

function projectionKey(entry: LedgerEntry) {
  if (entry.kind === 'rule_payment') return entry.occurrenceKey
  if (entry.kind === 'card_purchase' && entry.cardDebtId && entry.sourceRecordId)
    return `card_purchase:${entry.cardDebtId}:${entry.sourceRecordId}`
  return undefined
}

function ledgerEvent(entry: LedgerEntry): CalendarEvent | undefined {
  const key = prefix + entry.id
  const dateISO = entry.effectiveDateISO
  const transfer = entry.kind === 'pocket_transfer'
  const deltas = transfer ? Object.entries(entry.pocketDeltas ?? {}) : []
  const from = deltas.find(([, amount]) => amount < 0)
  const to = deltas.find(([, amount]) => amount > 0)
  if (transfer && (!from || !to)) return
  const amount = to?.[1] ?? entry.amount
  if (!amount || !Number.isFinite(amount)) return
  const source = transfer
    ? 'transfer'
    : entry.kind === 'yield_accrual'
      ? 'yield'
      : entry.kind === 'debt_payment'
        ? 'debt'
        : entry.kind === 'card_purchase'
          ? 'card_purchase'
          : entry.kind.startsWith('receivable_')
            ? 'receivable'
            : 'rule'
  return {
    key,
    id: key,
    source,
    dateISO,
    scheduledDateISO: dateISO,
    originalDateISO: dateISO,
    kind: transfer ? 'transfer' : amount < 0 ? 'expense' : 'income',
    title: entry.title,
    category: entry.category,
    amount,
    pocketId: from?.[0] ?? ledgerPrimaryPocketId(entry) ?? 'operating',
    toPocketId: to?.[0],
    installmentsTotal: entry.installmentsTotal,
    paid: true,
    skipped: false,
    isException: false,
    estimatedDate: Boolean(entry.estimatedDate),
    // Paid rows never use the projected balance (see movementBalance).
    balanceAfter: 0,
  }
}

/** The projection rolls older dates up to today. Only registered movements
 * move back to their effective day. Overdue obligations stay actionable today. */
export function timelineHistory(
  state: FinancialState,
  projected: readonly TimelineEvent[],
  today: string,
): CalendarEvent[] {
  const reversed = reversedLedgerIds(state)
  const entries = ledgerEntriesInRange(state, '0001-01-01', today).filter(
    (entry) =>
      entry.kind !== 'opening_balance' &&
      entry.kind !== 'balance_adjustment' &&
      !entry.reversesId &&
      !entry.kind.endsWith('_reversal') &&
      !reversed.has(entry.id) &&
      isValidISODate(entry.effectiveDateISO),
  )
  const matched = new Map<string, LedgerEntry[]>()
  for (const entry of entries) {
    const key = projectionKey(entry)
    if (!key) continue
    const group = matched.get(key)
    if (group) group.push(entry)
    else matched.set(key, [entry])
  }
  const consumed = new Set<string>()
  const events: CalendarEvent[] = []
  for (const event of projected) {
    if (!event.paid) {
      events.push(event)
      continue
    }
    const payments = matched.get(event.key)
    // Installments belong to their individual payment dates, never to an
    // additional row for the completed total.
    if (payments && payments.length > 1) continue
    const entry = payments?.[0]
    // A legacy occurrence may have lost its snapshot. Prefer the actual receipt
    // over a projected placeholder with no known amount.
    if (entry?.amount && event.historicalAmountUnknown) continue
    if (entry) consumed.add(entry.id)
    const snapshot = state.paidOccurrenceSnapshots?.[event.key]
    const paidAt = snapshot?.paidAtISO
    const dateISO =
      entry?.effectiveDateISO ??
      (paidAt && isValidISODate(paidAt) ? paidAt : event.scheduledDateISO)
    events.push({
      ...event,
      dateISO,
      estimatedDate: entry
        ? Boolean(entry.estimatedDate)
        : event.source === 'rule' &&
          (!paidAt || !isValidISODate(paidAt) || Boolean(snapshot?.paidDateEstimated)),
    })
  }
  for (const entry of entries) {
    if (consumed.has(entry.id)) continue
    const event = ledgerEvent(entry)
    if (event) events.push(event)
  }
  return events.sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))
}
