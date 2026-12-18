import type {
  AnswerEvent,
  AnswerFilter,
  AnswerTrendMonth,
  ChatAnswer,
  QueryScope,
} from '../../../../domain/chat/query/types'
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

/** Pending rows past their scheduled date read as overdue, not merely pending. */
export function eventStatusLabel(event: Pick<AnswerEvent, 'recordStatus' | 'overdue'>): string {
  if (event.recordStatus === 'pending' && event.overdue === true) return 'Atrasado'
  return recordStatusLabel(event.recordStatus)
}

export function eventStatusBadgeTone(
  event: Pick<AnswerEvent, 'recordStatus' | 'overdue'>,
): 'primary' | 'warning' | 'error' {
  if (event.recordStatus === 'pending' && event.overdue === true) return 'error'
  return event.recordStatus === 'paid' ? 'primary' : 'warning'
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

const ISO_DATE_LIKE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Scheduled date shown under the effective date when both differ, e.g.
 * "Programado 01 Dic". Missing, malformed or identical dates return undefined.
 */
export function eventScheduledLabel(
  event: Pick<AnswerEvent, 'dateISO' | 'scheduledDateISO'>,
): string | undefined {
  const scheduledDateISO = event.scheduledDateISO
  if (typeof scheduledDateISO !== 'string') return undefined
  if (!ISO_DATE_LIKE_RE.test(scheduledDateISO)) return undefined
  if (scheduledDateISO === event.dateISO) return undefined
  try {
    return `Programado ${formatSpanishDate(scheduledDateISO, 'short')}`
  } catch {
    return undefined
  }
}

/** Only pending plan rows backed by a rule can be marked paid from the answer. */
export function canMarkEventPaid(
  event: Pick<AnswerEvent, 'recordStatus' | 'source' | 'key'>,
): boolean {
  return (
    event.recordStatus === 'pending' &&
    event.source === 'rule' &&
    typeof event.key === 'string' &&
    event.key.trim() !== ''
  )
}

/**
 * Updates an events answer in-place after paying one of its pending rows inline,
 * keeping the row visible as paid so the user can see the status change or uncheck it.
 */
export function applyInlineEventPaid(answer: ChatAnswer, eventKey: string): ChatAnswer {
  if (answer.kind !== 'events') return answer
  const target = answer.events.find(
    (item) => item.key === eventKey && item.recordStatus === 'pending',
  )
  if (!target) return answer
  const events = answer.events.map((item) => {
    if (item.key !== eventKey) return item
    const next: AnswerEvent = { ...item, recordStatus: 'paid' }
    delete next.overdue
    return next
  })
  const shouldAdjustTotal =
    answer.total !== undefined && answer.scope === 'registered' && target.unknownAmount !== true
  const total = shouldAdjustTotal
    ? Math.max(0, (answer.total ?? 0) - Math.abs(target.amount))
    : answer.total
  return { ...answer, events, ...(total !== undefined ? { total } : {}) }
}

/**
 * Reverts an inline payment inside an events answer, restoring the row to pending
 * (and its prior overdue flag) plus the remaining pending total.
 */
export function revertInlineEventPaid(
  answer: ChatAnswer,
  eventKey: string,
  wasOverdue: boolean,
): ChatAnswer {
  if (answer.kind !== 'events') return answer
  const target = answer.events.find((item) => item.key === eventKey && item.recordStatus === 'paid')
  if (!target) return answer
  const events = answer.events.map((item) => {
    if (item.key !== eventKey) return item
    const next: AnswerEvent = { ...item, recordStatus: 'pending' }
    if (wasOverdue) next.overdue = true
    else delete next.overdue
    return next
  })
  const shouldAdjustTotal =
    answer.total !== undefined && answer.scope === 'registered' && target.unknownAmount !== true
  const total = shouldAdjustTotal ? (answer.total ?? 0) + Math.abs(target.amount) : answer.total
  return { ...answer, events, ...(total !== undefined ? { total } : {}) }
}

export interface ReceivableCollectionPart {
  readonly id: string
  readonly amount: number
}

/**
 * Updates a receivables answer in-place after collecting one or more accounts from the card.
 * Full collections keep the row's original amount visible (the row renders as "Cobrado");
 * partial collections update the row's remaining balance.
 */
export function applyInlineReceivableCollection(
  answer: ChatAnswer,
  parts: readonly ReceivableCollectionPart[],
): {
  answer: ChatAnswer
  applied: Array<{ id: string; collectedAmount: number; partial: boolean }>
} {
  if (answer.kind !== 'receivables' || parts.length === 0) {
    return { answer, applied: [] }
  }
  const byId = new Map<string, number>()
  for (const part of parts) {
    if (!Number.isFinite(part.amount) || part.amount <= 0) continue
    byId.set(part.id, (byId.get(part.id) ?? 0) + Math.round(part.amount))
  }
  if (byId.size === 0) return { answer, applied: [] }

  const applied: Array<{ id: string; collectedAmount: number; partial: boolean }> = []
  let totalCollected = 0
  const rows = answer.rows.map((row) => {
    const collected = byId.get(row.receivableId)
    if (collected === undefined || collected <= 0) return row
    const effective = Math.min(collected, Math.max(0, row.amount))
    const remaining = Math.max(0, row.amount - effective)
    const partial = remaining > 0
    totalCollected += effective
    applied.push({ id: row.receivableId, collectedAmount: effective, partial })
    return partial ? { ...row, amount: remaining } : row
  })
  if (applied.length === 0) return { answer, applied: [] }
  return {
    answer: { ...answer, rows, total: Math.max(0, answer.total - totalCollected) },
    applied,
  }
}

/**
 * Reverts an inline receivable collection in-place, restoring each affected row's balance
 * (for partial collections) and the card's remaining total.
 */
export function revertInlineReceivableCollection(
  answer: ChatAnswer,
  reverted: ReadonlyArray<{ id: string; collectedAmount: number; partial: boolean }>,
): ChatAnswer {
  if (answer.kind !== 'receivables' || reverted.length === 0) return answer
  const byId = new Map(reverted.map((entry) => [entry.id, entry]))
  let totalRestored = 0
  const rows = answer.rows.map((row) => {
    const entry = byId.get(row.receivableId)
    if (!entry) return row
    totalRestored += entry.collectedAmount
    return entry.partial ? { ...row, amount: row.amount + entry.collectedAmount } : row
  })
  return { ...answer, rows, total: answer.total + totalRestored }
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

/** Series the chart can show; 'both' groups expense and income side by side. */
export type TrendChartMode = 'both' | 'expense' | 'income'

function trendAmount(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0
}

/** Short axis label for a month, falling back to the ISO month when unlabeled. */
export function trendMonthLabel(month: Pick<AnswerTrendMonth, 'monthISO' | 'label'>): string {
  const label = (month.label ?? '').trim()
  if (label !== '') return label
  if (/^\d{4}-\d{2}$/.test(month.monthISO)) {
    const formatted = formatSpanishDate(`${month.monthISO}-01`, 'short')
    return formatted.split(' ')[1] ?? formatted
  }
  return '—'
}

/** Spend and income totals for the whole series, ignoring invalid values. */
export function trendTotals(months: ReadonlyArray<AnswerTrendMonth>): {
  expense: number
  income: number
} {
  let expense = 0
  let income = 0
  for (const month of months) {
    expense += trendAmount(month.expense)
    income += trendAmount(month.income)
  }
  return { expense, income }
}

/** Tallest visible bar for the mode, floored at 1 so ratios stay finite. */
export function trendBarScale(
  months: ReadonlyArray<AnswerTrendMonth>,
  mode: TrendChartMode = 'both',
): number {
  let max = 0
  for (const month of months) {
    if (mode !== 'income') max = Math.max(max, trendAmount(month.expense))
    if (mode !== 'expense') max = Math.max(max, trendAmount(month.income))
  }
  return max > 0 ? max : 1
}

/** Normalized bar height in 0–1; zero, negative and invalid values map to 0. */
export function trendBarRatio(value: number, maxValue: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 0
  return Math.min(1, value / maxValue)
}

/** Screen-reader label for one month column, including both amounts. */
export function trendMonthAccessibleLabel(
  month: AnswerTrendMonth,
  mode: TrendChartMode = 'both',
): string {
  const parts = [trendMonthLabel(month)]
  if (mode !== 'income') {
    parts.push(`Gasto ${formatCOP(trendAmount(month.expense))}`)
  }
  if (mode !== 'expense') {
    parts.push(`Ingreso ${formatCOP(trendAmount(month.income))}`)
  }
  return parts.join('. ')
}

export type ComparisonAnswerData = Extract<ChatAnswer, { kind: 'comparison' }>

/** Display amount: always non-negative COP, invalid values become zero. */
function comparisonAmount(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.abs(value)
}

/** "más" / "menos" / "Sin cambio" — purely descriptive, no judgment. */
export function comparisonDirectionLabel(answer: ComparisonAnswerData): string {
  switch (answer.direction) {
    case 'up':
      return 'más'
    case 'down':
      return 'menos'
    default:
      return 'Sin cambio'
  }
}

/** Absolute delta label, e.g. "$20.000 más". */
export function comparisonDeltaLabel(answer: ComparisonAnswerData): string {
  const delta = comparisonAmount(answer.delta)
  if (answer.direction === 'equal' || delta === 0) return 'Sin cambio'
  const direction = answer.direction === 'down' ? 'menos' : 'más'
  return `${formatCOP(delta)} ${direction}`
}

/** Signed percentage label, e.g. "+25 %"; "Sin base" without a previous amount. */
export function comparisonPercentLabel(answer: ComparisonAnswerData): string {
  if (answer.deltaPercent === null || !Number.isFinite(answer.deltaPercent)) return 'Sin base'
  const percent = Math.round(Math.abs(answer.deltaPercent))
  if (answer.direction === 'equal' || percent === 0) return '0 %'
  const sign = answer.direction === 'down' ? '−' : '+'
  return `${sign}${percent} %`
}

/** Delta sentence for the card; both amounts are already visible above it. */
export function comparisonSummary(answer: ComparisonAnswerData): string {
  const delta = comparisonDeltaLabel(answer)
  if (answer.direction === 'equal' || delta === 'Sin cambio') {
    return `Sin cambio frente a ${answer.previous.label}.`
  }
  const hasPercent = answer.deltaPercent !== null && Number.isFinite(answer.deltaPercent)
  const tail = hasPercent ? `(${comparisonPercentLabel(answer)})` : '(sin base de comparación)'
  return `${delta} que ${answer.previous.label} ${tail}.`
}
