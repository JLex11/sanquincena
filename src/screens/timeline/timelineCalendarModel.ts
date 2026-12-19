import { daysBetweenISO, formatSpanishDate } from '../../domain/format'
import { shiftCalendarMonth } from '../movements/calendarDates'
import type { EventRowItemData, TimelineListItem } from './timelineListItems'

export interface TimelineCalendarProps {
  currentMonth: string
  selected: string
  mode: 'month' | 'all'
  minMonth: string
  maxMonth: string
  activeMonths: ReadonlySet<string>
  onSelect: (month: string) => void
}

function weekdayIndex(dateISO: string) {
  return ((daysBetweenISO('1970-01-05', dateISO) % 7) + 7) % 7
}

export function monthKeys(minMonth: string, maxMonth: string): string[] {
  const result: string[] = []
  for (let month = minMonth; month <= maxMonth; month = shiftCalendarMonth(month, 1)) {
    result.push(month)
    if (month === maxMonth) break
  }
  return result
}

// Anchor the month nearest the viewport center, keeping the fractional offset
// so the strip can travel continuously even when the destination is off-screen.
export function monthAnchor(months: string[], position: number, width: number, edge: number) {
  const index = Math.max(0, Math.min(months.length - 1, Math.round(position)))
  const alignment = 0.5 + ((index - position) * width) / (2 * edge)
  return { key: months[index]!, alignment: Math.max(0, Math.min(1, alignment)) }
}

const weekdays = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

export function calendarDayTitle(dateISO: string, today: string) {
  const weekday = weekdays[weekdayIndex(dateISO)]!
  const label = dateISO === today ? `Hoy, ${weekday}` : weekday[0]!.toUpperCase() + weekday.slice(1)
  const date = formatSpanishDate(dateISO, 'short').replace(/^0/, '').toLowerCase()
  return `${label} ${date}`
}

type CalendarItem =
  | TimelineListItem
  | { type: 'dayHeader'; key: string; data: { dateISO: string; label: string } }
  | { type: 'dayRow'; key: string; data: EventRowItemData }

export function calendarItems(
  items: readonly TimelineListItem[],
  mode: TimelineCalendarProps['mode'],
  selected: string,
  today: string,
): readonly CalendarItem[] {
  if (mode === 'all') return items
  const rows: CalendarItem[] = []
  let lastDate: string | undefined
  for (const item of items) {
    if (item.type !== 'eventRow' || item.data.dateISO.slice(0, 7) !== selected) continue
    const { dateISO } = item.data
    if (lastDate !== dateISO) {
      rows.push({
        type: 'dayHeader',
        key: `day:${dateISO}`,
        data: { dateISO, label: calendarDayTitle(dateISO, today) },
      })
      lastDate = dateISO
    }
    rows.push({ ...item, type: 'dayRow' })
  }
  return rows
}

export function activityMonths(items: readonly TimelineListItem[]) {
  const months = new Set<string>()
  for (const item of items) if (item.type === 'monthHeader') months.add(item.data.monthKey)
  return months
}

export function nearbyActivity(dates: ReadonlySet<string>, selected: string) {
  let previous: string | undefined
  let next: string | undefined
  for (const date of dates) {
    if (date > selected && (!next || date < next)) next = date
    if (date < selected && (!previous || date > previous)) previous = date
  }
  return next ?? previous
}
