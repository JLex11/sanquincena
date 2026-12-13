import { stripAccents } from '../../domain/chat/normalize'
import { formatCOP, formatSpanishDate, todayISODate } from '../../domain/format'
import { isValidISODate } from '../../domain/inbox/dates'
import type { ReceiptItem } from '../../storage/receiptRepository'
import { receiptSourceLabel, receiptStatusLabel } from './receiptCopy'

export function receiptSummary(item: ReceiptItem) {
  const analysis = item.analysis
  const parsed =
    analysis?.status === 'accepted' || analysis?.status === 'review' ? analysis : undefined
  const draft = parsed?.draft
  const observation = parsed?.observation
  const dateISO =
    [item.registration?.effectiveDateISO, draft?.startDateISO, observation?.occurredAtISO].find(
      (date) => date && isValidISODate(date),
    ) ?? receiptCreationDay(item)
  return {
    title: draft?.title ?? observation?.merchant ?? 'Comprobante',
    category: draft?.category ?? observation?.category,
    amount: draft?.amount ?? observation?.amount,
    dateISO,
    income: (draft?.kind ?? observation?.direction) === 'income',
  }
}

function receiptCreationDay(item: ReceiptItem) {
  const created = new Date(item.createdAtISO)
  return todayISODate(Number.isFinite(created.getTime()) ? created : undefined)
}

const normalize = (text: string) => stripAccents(text.toLowerCase())

export function receiptGroups(items: readonly ReceiptItem[], query: string) {
  const filter = normalize(query.trim())
  const pending: ReceiptItem[] = []
  const months = new Map<string, { item: ReceiptItem; dateISO: string }[]>()
  for (const item of items) {
    if (item.status === 'ignored') continue
    const { dateISO, title, category, amount } = receiptSummary(item)
    if (
      filter &&
      !normalize(
        [
          title,
          category,
          amount,
          amount !== undefined ? formatCOP(amount) : '',
          dateISO,
          formatSpanishDate(dateISO, 'monthYear'),
          receiptStatusLabel(item.status),
          receiptSourceLabel(item.source),
        ].join(' '),
      ).includes(filter)
    )
      continue
    if (item.status !== 'registered') {
      pending.push(item)
      continue
    }
    const key = dateISO.slice(0, 7)
    const group = months.get(key)
    if (group) group.push({ item, dateISO })
    else months.set(key, [{ item, dateISO }])
  }
  const groups = Array.from(months.keys())
    .sort()
    .reverse()
    .map((key) => {
      const entries = months
        .get(key)!
        .sort((a, b) => b.dateISO.localeCompare(a.dateISO))
        .map((entry) => entry.item)
      const month = formatSpanishDate(`${key}-01`, 'monthYear').split(' ')[0]!
      return {
        key,
        title: month.charAt(0).toUpperCase() + month.slice(1),
        year: key.slice(0, 4),
        entries,
      }
    })
  if (pending.length)
    groups.unshift({ key: 'pending', title: 'Pendientes', year: '', entries: pending })
  return groups
}
