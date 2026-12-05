import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { receiptSourceLabel, receiptStatusLabel } from '../receipts/receiptCopy'

export interface ReceiptStackSummary {
  total: number
  /** Items that already left the queue (review, registered, failed or ignored). */
  done: number
  busy: number
  review: number
  registered: number
  failed: number
  ignored: number
  label: string
}

export interface ReceiptStackRowModel {
  title: string
  amountLabel?: string
  amountIsIncome: boolean
  meta: string
  statusLabel: string
  busy: boolean
  duplicate: boolean
  error?: string
}

/** Aggregate used by the chat header: counts plus the one-line live state. */
export function summarizeReceiptStack(items: readonly ReceiptItem[]): ReceiptStackSummary {
  let busy = 0
  let review = 0
  let registered = 0
  let failed = 0
  let ignored = 0

  for (const item of items) {
    switch (item.status) {
      case 'queued':
      case 'processing':
        busy += 1
        break
      case 'review':
        review += 1
        break
      case 'registered':
        registered += 1
        break
      case 'failed':
        failed += 1
        break
      case 'ignored':
        ignored += 1
        break
    }
  }

  const total = items.length
  const done = review + registered + failed + ignored
  let label = 'Comprobantes'
  if (total === 0) {
    label = 'Sin comprobantes'
  } else if (busy > 0) {
    label = done === 0 ? 'Leyendo comprobantes…' : `Leyendo ${done} de ${total}…`
  } else if (review > 0) {
    label = `${review} por revisar`
    if (registered > 0) label += ` · ${registered} registrado${registered === 1 ? '' : 's'}`
  } else if (failed > 0) {
    label = `${failed} con error`
  } else if (registered > 0) {
    label = `${registered} registrado${registered === 1 ? '' : 's'}`
    if (ignored > 0) label += ` · ${ignored} ignorado${ignored === 1 ? '' : 's'}`
  } else if (ignored > 0 && ignored === total) {
    label = total === 1 ? 'Ignorado' : `${total} ignorados`
  }

  return {
    total,
    done,
    busy,
    review,
    registered,
    failed,
    ignored,
    label,
  }
}

/** Everything a compact row needs, derived from the OCR analysis when present. */
export function receiptStackRowModel(item: ReceiptItem, todayISO?: string): ReceiptStackRowModel {
  const analysis = item.analysis
  const observation =
    analysis?.status === 'accepted' || analysis?.status === 'review'
      ? analysis.observation
      : undefined
  const draft =
    analysis?.status === 'accepted' || analysis?.status === 'review' ? analysis.draft : undefined
  const amount = observation?.amount ?? draft?.amount
  const dateISO = observation?.occurredAtISO ?? todayISO ?? item.createdAtISO.slice(0, 10)
  const pages = item.pageFileNames.length
  const busy = item.status === 'queued' || item.status === 'processing'
  const meta = [
    formatSpanishDate(dateISO, 'short'),
    receiptSourceLabel(item.source),
    pages > 1 ? `${pages} páginas` : undefined,
  ]
    .filter((value): value is string => value !== undefined)
    .join(' · ')

  return {
    title: draft?.title ?? observation?.merchant ?? 'Comprobante',
    ...(amount !== undefined && !busy ? { amountLabel: formatCOP(amount) } : {}),
    amountIsIncome: observation?.direction === 'income',
    meta,
    statusLabel: receiptStatusLabel(item.status),
    busy,
    duplicate: item.duplicateOf !== undefined,
    ...(item.status === 'failed' ? { error: item.error ?? 'No se pudo leer el comprobante.' } : {}),
  }
}
