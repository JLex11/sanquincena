import { addDaysISO, daysBetweenISO, formatSpanishDate } from '../../domain/format'
import type { TimelineListItem } from './timelineListItems'

export interface TimelineCalendarProps {
  today: string
  selected: string
  mode: 'day' | 'month' | 'all'
  minDate: string
  maxDate: string
  activeDates: ReadonlySet<string>
  onSelect: (dateISO: string) => void
}

function weekdayIndex(dateISO: string) {
  return ((daysBetweenISO('1970-01-05', dateISO) % 7) + 7) % 7
}

export function weekDates(dateISO: string): string[] {
  const offset = weekdayIndex(dateISO)
  return Array.from({ length: 7 }, (_, index) => addDaysISO(dateISO, index - offset))
}

const weekdays = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

export function calendarDayTitle(dateISO: string, today: string) {
  const weekday = weekdays[weekdayIndex(dateISO)]!
  const label = dateISO === today ? `Hoy, ${weekday}` : weekday[0]!.toUpperCase() + weekday.slice(1)
  const date = formatSpanishDate(dateISO, 'short').replace(/^0/, '').toLowerCase()
  return `${label} ${date}`
}

export function calendarItems(
  items: readonly TimelineListItem[],
  mode: TimelineCalendarProps['mode'],
  selected: string,
) {
  if (mode === 'all') return items
  if (mode === 'day')
    return items.filter((item) => item.type === 'eventRow' && item.data.dateISO === selected)
  const month = selected.slice(0, 7)
  return items.filter((item) =>
    item.type === 'monthHeader'
      ? item.data.monthKey === month
      : item.type === 'eventRow' && item.data.dateISO.startsWith(month),
  )
}

export function activityDates(items: readonly TimelineListItem[]) {
  const dates = new Set<string>()
  for (const item of items) if (item.type === 'eventRow') dates.add(item.data.dateISO)
  return dates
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
