import type { DailyProjectionPoint, TimelineEvent } from '../../domain/types'

/**
 * One row of the day panel. `amount` is the exact change this event applied to
 * the projected total (the sum of the day rows equals the chart delta), not the
 * economic amount stored in the event.
 */
export interface DayMovementRow {
  key: string
  title: string
  subtitle: string
  amount: number
  tone: 'income' | 'expense'
  source: TimelineEvent['source']
}

export interface DayMovementsModel {
  dateISO: string
  rows: DayMovementRow[]
  net: number
  /** Events kept in the timeline but with no effect on the total (paid, transfer, card). */
  omittedCount: number
}

export interface BuildDayMovementsInput {
  points: readonly DailyProjectionPoint[]
  index: number
  events: readonly TimelineEvent[] | undefined
  /** Rounded total right before the first projected day (used for index 0). */
  startingTotal: number
}

/** Groups a projection timeline once so the scrub only pays an O(1) lookup per frame. */
export function indexTimelineEventsByDate(
  events: readonly TimelineEvent[],
): Map<string, TimelineEvent[]> {
  const byDate = new Map<string, TimelineEvent[]>()
  for (const event of events) {
    const bucket = byDate.get(event.dateISO)
    if (bucket) bucket.push(event)
    else byDate.set(event.dateISO, [event])
  }
  return byDate
}

function sourceLabel(event: TimelineEvent): string {
  switch (event.source) {
    case 'yield':
      return 'Rendimiento estimado'
    case 'debt':
      return 'Deuda'
    case 'receivable':
      return 'Por cobrar'
    case 'card_purchase':
      return 'Compra con tarjeta'
    case 'transfer':
      return 'Entre bolsillos'
    case 'scenario':
      return 'Escenario'
    default:
      return event.category.trim() || 'Movimiento'
  }
}

function subtitleFor(event: TimelineEvent): string {
  const parts: string[] = []
  // The projection clamps past-due occurrences to the start date, so a date
  // mismatch means the movement arrived overdue rather than moved by choice.
  if (event.scheduledDateISO !== event.dateISO) parts.push('Vencido')
  if (event.isException && !event.skipped) parts.push('Ajustado')
  parts.push(sourceLabel(event))
  return parts.join(' · ')
}

/**
 * Builds the movements that explain one projected day.
 *
 * Deltas come from `balanceAfter` (the running total after each event), which
 * makes transfers, paid occurrences and card purchases fall out naturally with
 * a zero delta while keeping the rest exact. Those zero-delta events are
 * counted as omitted so the UI can explain why they are not listed.
 */
export function buildDayMovements(input: BuildDayMovementsInput): DayMovementsModel | null {
  const point = input.points[input.index]
  if (!point) return null

  const events = input.events ?? []
  let previousTotal =
    input.index > 0 ? input.points[input.index - 1]!.total : Math.round(input.startingTotal)
  const rows: DayMovementRow[] = []
  let omittedCount = 0

  for (const event of events) {
    const delta = event.balanceAfter - previousTotal
    previousTotal = event.balanceAfter
    if (delta === 0) {
      omittedCount += 1
      continue
    }
    rows.push({
      key: event.key,
      title: event.title,
      subtitle: subtitleFor(event),
      amount: delta,
      tone: delta > 0 ? 'income' : 'expense',
      source: event.source,
    })
  }

  let net = 0
  for (const row of rows) net += row.amount

  return { dateISO: point.dateISO, rows, net, omittedCount }
}
