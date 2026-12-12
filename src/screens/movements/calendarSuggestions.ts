import { calendarEventsForMonth } from '../../domain/calendarEvents'

export interface CalendarSuggestion {
  readonly key: string
  readonly dateISO: string
  readonly label: string
  readonly accessibilityLabel: string
}

/**
 * Sugerencias del rail para un mes: primero los días de pago habituales
 * (1 y 15), luego las fechas especiales en orden cronológico. Un evento que
 * cae el 1 o el 15 se fusiona en ese chip; si dos eventos comparten día, el
 * chip de evento los une con «y» y el chip de pago resume el primero con
 * «(+N)» para no empujar el Día 15. La accesibilidad conserva todos los nombres.
 */
export function calendarSuggestions(monthISO: string): readonly CalendarSuggestion[] {
  const dayOne = `${monthISO}-01`
  const dayFifteen = `${monthISO}-15`
  const namesByDate = new Map<string, string[]>()
  for (const event of calendarEventsForMonth(monthISO)) {
    const names = namesByDate.get(event.dateISO)
    if (names === undefined) namesByDate.set(event.dateISO, [event.name])
    else names.push(event.name)
  }

  const paydays = [
    { dateISO: dayOne, label: 'Día 1' },
    { dateISO: dayFifteen, label: 'Día 15' },
  ].map<CalendarSuggestion>(({ dateISO, label }) => {
    const names = namesByDate.get(dateISO)
    if (names === undefined || names.length === 0) {
      return { key: dateISO, dateISO, label, accessibilityLabel: label }
    }
    const first = names[0] ?? ''
    const summary = names.length === 1 ? first : `${first} (+${names.length - 1})`
    return {
      key: dateISO,
      dateISO,
      label: `${label} · ${summary}`,
      accessibilityLabel: `${label}, ${names.join(' y ')}`,
    }
  })

  const events = [...namesByDate.entries()]
    .filter(([dateISO]) => dateISO !== dayOne && dateISO !== dayFifteen)
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map<CalendarSuggestion>(([dateISO, names]) => ({
      key: dateISO,
      dateISO,
      label: `${Number(dateISO.slice(8, 10))} · ${names.join(' y ')}`,
      accessibilityLabel: names.join(' y '),
    }))

  return [...paydays, ...events]
}
