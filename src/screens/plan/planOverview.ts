import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { TimelineEvent } from '../../domain/types'
import { nextTimelineEvents } from './timelinePreview'

export function projectionCaption(
  dateISO: string | undefined,
  todayISO: string,
  hasCashFlow: boolean,
  currentBalance: number | undefined,
) {
  const label = !dateISO
    ? 'Saldo proyectado'
    : dateISO === todayISO
      ? 'Saldo proyectado al cierre de hoy'
      : `Saldo proyectado al ${formatSpanishDate(dateISO)}`
  const detail =
    currentBalance !== undefined
      ? `Saldo actual · ${formatCOP(currentBalance)}`
      : hasCashFlow
        ? 'Según los movimientos registrados'
        : 'Sin cambios previstos en el saldo'
  return { label, detail }
}

export function planOverview(events: readonly TimelineEvent[], todayISO: string) {
  const pending = events.filter(
    (event) => !event.skipped && !event.paid && event.dateISO >= todayISO,
  )
  // Daily interest changes the estimate but must not crowd scheduled payments out of the preview.
  const scheduled = pending.filter(
    (event) => event.source !== 'yield' && event.scheduledDateISO >= todayISO,
  )
  return {
    upcoming: nextTimelineEvents(scheduled, todayISO, 2),
    hasCashFlow: pending.some((event) => event.kind !== 'transfer' && event.amount !== 0),
  }
}
