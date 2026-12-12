import { addDaysISO, daysInMonth } from './format'

/**
 * Fechas especiales del calendario colombiano. Se calculan por año porque
 * varias se mueven: los festivos de la Ley Emiliani caen el lunes siguiente y
 * los de Pascua dependen de la fecha de Semana Santa.
 */
export type CalendarEventKind = 'festivo' | 'celebracion'

export interface CalendarEvent {
  readonly dateISO: string
  readonly name: string
  readonly kind: CalendarEventKind
}

interface FixedEvent {
  readonly month: number
  readonly day: number
  readonly name: string
  readonly kind: CalendarEventKind
}

interface EmilianiEvent {
  readonly month: number
  readonly day: number
  readonly name: string
}

interface EasterEvent {
  /** Días desde el domingo de Pascua; los negativos caen antes. */
  readonly offset: number
  readonly name: string
}

interface NthWeekdayEvent {
  readonly month: number
  /** 0 = domingo … 6 = sábado. */
  readonly weekday: number
  readonly nth: number
  readonly name: string
}

interface LastWeekdayEvent {
  readonly month: number
  /** 0 = domingo … 6 = sábado. */
  readonly weekday: number
  readonly name: string
}

const FIXED_EVENTS: readonly FixedEvent[] = [
  // Festivos que no se trasladan.
  { month: 1, day: 1, name: 'Año Nuevo', kind: 'festivo' },
  { month: 5, day: 1, name: 'Día del Trabajo', kind: 'festivo' },
  { month: 7, day: 20, name: 'Día de la Independencia', kind: 'festivo' },
  { month: 8, day: 7, name: 'Batalla de Boyacá', kind: 'festivo' },
  { month: 12, day: 8, name: 'Inmaculada Concepción', kind: 'festivo' },
  { month: 12, day: 25, name: 'Navidad', kind: 'festivo' },
  // Celebraciones con fecha fija (no son festivos oficiales).
  { month: 3, day: 8, name: 'Día de la Mujer', kind: 'celebracion' },
  { month: 10, day: 31, name: 'Halloween', kind: 'celebracion' },
  { month: 12, day: 7, name: 'Día de las Velitas', kind: 'celebracion' },
  { month: 12, day: 24, name: 'Nochebuena', kind: 'celebracion' },
  { month: 12, day: 31, name: 'Fin de año', kind: 'celebracion' },
]

/** Ley 51 de 1983 (Emiliani): se trasladan al lunes siguiente. */
const EMILIANI_EVENTS: readonly EmilianiEvent[] = [
  { month: 1, day: 6, name: 'Día de los Reyes Magos' },
  { month: 3, day: 19, name: 'Día de San José' },
  { month: 6, day: 29, name: 'San Pedro y San Pablo' },
  { month: 8, day: 15, name: 'Asunción de la Virgen' },
  { month: 10, day: 12, name: 'Día de la Raza' },
  { month: 11, day: 1, name: 'Todos los Santos' },
  { month: 11, day: 11, name: 'Independencia de Cartagena' },
]

/** Festivos que dependen de la Pascua; ya incluyen el traslado al lunes. */
const EASTER_EVENTS: readonly EasterEvent[] = [
  { offset: -3, name: 'Jueves Santo' },
  { offset: -2, name: 'Viernes Santo' },
  { offset: 43, name: 'Ascensión del Señor' },
  { offset: 64, name: 'Corpus Christi' },
  { offset: 71, name: 'Sagrado Corazón' },
]

const NTH_WEEKDAY_EVENTS: readonly NthWeekdayEvent[] = [
  { month: 5, weekday: 0, nth: 2, name: 'Día de la Madre' },
  { month: 6, weekday: 0, nth: 3, name: 'Día del Padre' },
  { month: 9, weekday: 6, nth: 3, name: 'Amor y Amistad' },
]

const LAST_WEEKDAY_EVENTS: readonly LastWeekdayEvent[] = [
  { month: 4, weekday: 6, name: 'Día del Niño' },
]

function pad(value: number, length: 2 | 4): string {
  return String(value).padStart(length, '0')
}

function isoDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`
}

/** 0 = domingo … 6 = sábado, sin depender del huso horario del dispositivo. */
function weekdayOf(dateISO: string): number {
  const date = new Date(0)
  date.setUTCFullYear(
    Number(dateISO.slice(0, 4)),
    Number(dateISO.slice(5, 7)) - 1,
    Number(dateISO.slice(8, 10)),
  )
  date.setUTCHours(0, 0, 0, 0)
  return date.getUTCDay()
}

function nextMonday(dateISO: string): string {
  const weekday = weekdayOf(dateISO)
  return weekday === 1 ? dateISO : addDaysISO(dateISO, (8 - weekday) % 7)
}

function nthWeekdayISO(year: number, month: number, weekday: number, nth: number): string {
  const firstISO = isoDate(year, month, 1)
  const offset = (weekday - weekdayOf(firstISO) + 7) % 7
  return addDaysISO(firstISO, offset + (nth - 1) * 7)
}

function lastWeekdayISO(year: number, month: number, weekday: number): string {
  const lastISO = isoDate(year, month, daysInMonth(year, month))
  return addDaysISO(lastISO, -((weekdayOf(lastISO) - weekday + 7) % 7))
}

/**
 * Domingo de Pascua gregoriano (Meeus/Jones/Butcher). El algoritmo es
 * proléptico, así que también responde para los años fuera de 1583–4099.
 */
function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return isoDate(year, month, day)
}

function buildYear(year: number): CalendarEvent[] {
  const events: CalendarEvent[] = []
  for (const event of FIXED_EVENTS) {
    events.push({
      dateISO: isoDate(year, event.month, event.day),
      name: event.name,
      kind: event.kind,
    })
  }
  for (const event of EMILIANI_EVENTS) {
    events.push({
      dateISO: nextMonday(isoDate(year, event.month, event.day)),
      name: event.name,
      kind: 'festivo',
    })
  }
  const easter = easterSunday(year)
  for (const event of EASTER_EVENTS) {
    events.push({
      dateISO: addDaysISO(easter, event.offset),
      name: event.name,
      kind: 'festivo',
    })
  }
  for (const event of NTH_WEEKDAY_EVENTS) {
    events.push({
      dateISO: nthWeekdayISO(year, event.month, event.weekday, event.nth),
      name: event.name,
      kind: 'celebracion',
    })
  }
  for (const event of LAST_WEEKDAY_EVENTS) {
    events.push({
      dateISO: lastWeekdayISO(year, event.month, event.weekday),
      name: event.name,
      kind: 'celebracion',
    })
  }
  return events.sort((left, right) => {
    if (left.dateISO !== right.dateISO) return left.dateISO < right.dateISO ? -1 : 1
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  })
}

const yearCache = new Map<number, readonly CalendarEvent[]>()

/** Todas las fechas especiales de un año, ordenadas por día. */
export function calendarEventsForYear(year: number): readonly CalendarEvent[] {
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    throw new RangeError(`Invalid year: ${year}`)
  }
  const cached = yearCache.get(year)
  if (cached !== undefined) return cached
  const events = buildYear(year)
  yearCache.set(year, events)
  return events
}

/** Fechas especiales de un mes ISO (`YYYY-MM`), ordenadas por día. */
export function calendarEventsForMonth(monthISO: string): readonly CalendarEvent[] {
  if (!/^\d{4}-\d{2}$/.test(monthISO)) {
    throw new RangeError(`Invalid month "${monthISO}". Expected YYYY-MM.`)
  }
  const year = Number(monthISO.slice(0, 4))
  const month = Number(monthISO.slice(5, 7))
  // Valida el año (1–9999) y el mes (1–12), también los 29 de febrero.
  daysInMonth(year, month)
  const prefix = `${monthISO}-`
  return calendarEventsForYear(year).filter((event) => event.dateISO.startsWith(prefix))
}
