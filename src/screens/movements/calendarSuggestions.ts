import { calendarEventsForMonth } from '../../domain/calendarEvents'

export interface CalendarSuggestion {
  readonly key: string
  readonly dateISO: string
  readonly label: string
}

/**
 * Sugerencias del rail para un mes: los días de pago habituales (1 y 15) más
 * las fechas especiales del mes, en orden cronológico. Cuando una fecha
 * especial cae el 1 o el 15, la etiqueta se fusiona para no duplicar el chip.
 */
export function calendarSuggestions(monthISO: string): readonly CalendarSuggestion[] {
  const labels = new Map<string, string>([
    [`${monthISO}-01`, 'Día 1'],
    [`${monthISO}-15`, 'Día 15'],
  ])
  for (const event of calendarEventsForMonth(monthISO)) {
    const label = labels.get(event.dateISO)
    const day = Number(event.dateISO.slice(8, 10))
    labels.set(
      event.dateISO,
      label === undefined ? `${day} · ${event.name}` : `${label} · ${event.name}`,
    )
  }
  return [...labels.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([dateISO, label]) => ({ key: dateISO, dateISO, label }))
}
