import type { AnswerEvent, AnswerFilter, QueryScope } from '../../../../domain/chat/query/types'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'

/** Rows shown before the "Ver todos" control expands the list inline. */
export const EVENT_PREVIEW_COUNT = 5

export function scopeLabel(scope: QueryScope | undefined): string | undefined {
  switch (scope) {
    case 'paid':
      return 'Pagado'
    case 'registered':
      return 'Registrado'
    default:
      return undefined
  }
}

export function scopeBadgeTone(scope: QueryScope | undefined): 'primary' | 'warning' | undefined {
  switch (scope) {
    case 'paid':
      return 'primary'
    case 'registered':
      return 'warning'
    default:
      return undefined
  }
}

export function recordStatusLabel(status: AnswerEvent['recordStatus']): string {
  return status === 'paid' ? 'Pagado' : 'Pendiente'
}

export function recordStatusBadgeTone(status: AnswerEvent['recordStatus']): 'primary' | 'warning' {
  return status === 'paid' ? 'primary' : 'warning'
}

/** Signed COP label: income adds "+", expenses keep the negative sign. */
export function eventAmountLabel(
  event: Pick<AnswerEvent, 'amount' | 'kind' | 'unknownAmount'>,
): string {
  if (event.unknownAmount) return '—'
  const signed = event.kind === 'income' ? Math.abs(event.amount) : -Math.abs(event.amount)
  return formatCOP(signed, { signed: true })
}

export function eventDateLabel(event: Pick<AnswerEvent, 'dateISO' | 'estimatedDate'>): string {
  const label = formatSpanishDate(event.dateISO, 'short')
  return event.estimatedDate ? `${label} · est.` : label
}

/** Share as a whole percentage, clamped to 0–100. */
export function sharePercent(share: number): number {
  if (!Number.isFinite(share)) return 0
  const clamped = Math.min(Math.max(share, 0), 1)
  return Math.round(clamped * 100)
}

/** Width for the share bar track, clamped and kept to one decimal. */
export function shareBarWidth(share: number): `${number}%` {
  if (!Number.isFinite(share)) return '0%'
  const clamped = Math.min(Math.max(share, 0), 1)
  return `${Math.round(clamped * 1000) / 10}%`
}

/** Narrows the answer filter to a single event without mutating the base filter. */
export function eventFilter(event: AnswerEvent, base: AnswerFilter): AnswerFilter {
  return {
    ...base,
    kind: event.kind,
    period: { startISO: event.dateISO, endISO: event.dateISO },
    category: event.category,
    source: event.source,
    scope: event.recordStatus === 'paid' ? 'paid' : 'registered',
  }
}
