import {
  addDaysISO,
  clampDayOfMonth,
  daysBetweenISO,
  daysInMonth,
  formatSpanishDate,
} from '../../format'
import { payPeriods, resolvePayCycle } from '../../payCycle'
import type { FinancialState } from '../../types'
import type { QueryDirection, QueryPeriod, QuerySpec } from './types'

/** Calendar halves are the parser fallback. Bind relative requests to real
 * paydays before recording the query, including both sides of a comparison. */
export function withPayPeriods(
  spec: QuerySpec,
  state: FinancialState,
  todayISO: string,
  days?: readonly number[],
): QuerySpec {
  if (spec.kind === 'compound' && spec.queries?.every((query) => query.kind !== 'compound')) {
    return {
      ...spec,
      queries: spec.queries.map((query) => withPayPeriods(query, state, todayISO, days)),
    }
  }
  const relative = (p?: QueryPeriod) => p?.id === 'this_semimonth' || p?.id === 'last_semimonth'
  if (!relative(spec.period) && !relative(spec.comparePeriod)) return spec
  const cycle = resolvePayCycle(state, days, todayISO)
  const periods = payPeriods(cycle, todayISO)
  if (!periods.current) return spec
  const forward = spec.kind === 'projection' || spec.kind === 'upcoming'
  function bind(p: QueryPeriod) {
    if (!relative(p)) return p
    const range = p.id === 'this_semimonth' ? periods.current : periods.previous
    if (!range) return p
    const startISO = range.startISO
    const endISO =
      forward && p.id === 'this_semimonth' ? (periods.currentEndISO ?? range.endISO) : range.endISO
    return { ...p, startISO, endISO, label: explicitRangeLabel(startISO, endISO, todayISO) }
  }
  const query = { ...spec }
  if (spec.period) query.period = bind(spec.period)
  if (spec.comparePeriod) query.comparePeriod = bind(spec.comparePeriod)
  else if (spec.compare === 'previous_period' && query.period && relative(query.period)) {
    const endISO = addDaysISO(query.period.startISO, -1)
    const startISO = cycle.previousPaydaysISO.find((d) => d <= endISO)
    if (startISO)
      query.comparePeriod = {
        id: 'custom',
        startISO,
        endISO,
        label: explicitRangeLabel(startISO, endISO, todayISO),
        direction: 'past',
      }
  }
  return query
}

interface ISODateParts {
  year: number
  month: number
  day: number
}

interface PeriodMatch {
  matched: boolean
  period: QueryPeriod | null
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

const FULL_MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
}

const SHORT_MONTHS: Record<string, number> = {
  ene: 1,
  feb: 2,
  mar: 3,
  abr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  sep: 9,
  sept: 9,
  set: 9,
  oct: 10,
  nov: 11,
  dic: 12,
}

// «del 1 al 15 de diciembre», «entre el 1 y el 15 de diciembre»,
// «del 1 de diciembre de 2025 al 5 de enero de 2026», «20 dic al 5 ene».
const EXPLICIT_RANGE_RE =
  /\b(?:del|desde el|desde|entre el|entre|de)?\s*(\d{1,2})(?:\s+(?:de\s+)?([a-z]+))?(?:\s+(?:de\s+|del\s+)?(\d{4}))?\s*(?:al|a|hasta|y|–|-)\s*(?:el\s+)?(\d{1,2})(?:\s+(?:de\s+)?([a-z]+))?(?:\s+(?:de\s+|del\s+)?(\d{4}))?/

const NAMED_MONTH_RE = new RegExp(
  `\\b(${Object.keys(FULL_MONTHS).join('|')})\\b` +
    '(?:\\s+(?:de\\s+|del\\s+)?(?:el\\s+)?(?:ano\\s+)?(\\d{4})\\b)?',
)

const NO_MATCH: PeriodMatch = { matched: false, period: null }

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function parseISODate(dateISO: string): ISODateParts | null {
  const match = ISO_DATE_RE.exec(dateISO)
  if (!match) return null

  const year = Number.parseInt(match[1] ?? '', 10)
  const month = Number.parseInt(match[2] ?? '', 10)
  const day = Number.parseInt(match[3] ?? '', 10)
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null

  try {
    if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null
  } catch {
    return null
  }

  return { year, month, day }
}

function makeISO(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  if (!Number.isInteger(day)) return null

  try {
    if (day < 1 || day > daysInMonth(year, month)) return null
  } catch {
    return null
  }

  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`
}

function monthNumberFromName(name: string | undefined): number | null {
  if (!name) return null
  return FULL_MONTHS[name] ?? SHORT_MONTHS[name] ?? null
}

function buildPeriod(
  id: QueryPeriod['id'],
  startISO: string,
  endISO: string,
  label: string,
  direction: QueryDirection,
): QueryPeriod | null {
  if (!parseISODate(startISO) || !parseISODate(endISO)) return null
  if (daysBetweenISO(startISO, endISO) < 0) return null
  return { id, startISO, endISO, label, direction }
}

function startOfWeekISO(dateISO: string): string {
  const parts = parseISODate(dateISO)
  if (!parts) return dateISO

  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  const mondayOffset = (date.getUTCDay() + 6) % 7
  return addDaysISO(dateISO, -mondayOffset)
}

function spanishMonthName(year: number, month: number): string {
  const firstDayISO = makeISO(year, month, 1)
  if (!firstDayISO) return ''
  return formatSpanishDate(firstDayISO, 'monthYear').split(' ')[0] ?? ''
}

function shortMonthName(dateISO: string): string {
  return (formatSpanishDate(dateISO, 'short').split(' ')[1] ?? '').toLowerCase()
}

function explicitRangeLabel(startISO: string, endISO: string, todayISO: string): string {
  const start = parseISODate(startISO)
  const end = parseISODate(endISO)
  const today = parseISODate(todayISO)
  if (!start || !end || !today) return ''

  const sameMonth = start.year === end.year && start.month === end.month
  const startShort = shortMonthName(startISO)
  const endShort = shortMonthName(endISO)

  if (sameMonth) {
    const days = start.day === end.day ? `${start.day}` : `${start.day}–${end.day}`
    const base = `${days} ${startShort}`
    return start.year === today.year ? base : `${base} ${start.year}`
  }

  const crossesYear = start.year !== end.year
  const showStartYear = crossesYear || start.year !== today.year
  const showEndYear = crossesYear || end.year !== today.year
  const left = `${start.day} ${startShort}${showStartYear ? ` ${start.year}` : ''}`
  const right = `${end.day} ${endShort}${showEndYear ? ` ${end.year}` : ''}`
  return `${left} – ${right}`
}

function parseExplicitRange(
  text: string,
  today: ISODateParts,
  todayISO: string,
  defaultDirection: QueryDirection,
): PeriodMatch {
  const match = EXPLICIT_RANGE_RE.exec(text)
  if (!match) return NO_MATCH

  const startMonth = monthNumberFromName(match[2])
  const endMonth = monthNumberFromName(match[5])
  if (startMonth === null && endMonth === null) {
    // If either number was followed by a non-month word ("entre 5 y 10 mil",
    // "de 3 a 6 cuotas"), it is not a day range.
    if (match[2] || match[5]) return NO_MATCH
    // Allow monthless current-month day ranges only with an explicit range
    // preposition ("del 5 al 12", "entre el 3 y el 10") and no unit/currency
    // word right after the second number.
    const matchedText = match[0] ?? ''
    if (!/^(?:del|desde el|desde|entre el|entre)\b/.test(matchedText)) return NO_MATCH
    const afterMatch = text.slice(match.index + matchedText.length)
    if (
      /^\s*(?:mil|k|millon(?:es)?|lucas?|pesos?|cop|usd|cuotas?|dias?|semanas?|mes(?:es)?|anos?|%)\b/.test(
        afterMatch,
      )
    ) {
      return NO_MATCH
    }
    const startDay = Number.parseInt(match[1] ?? '', 10)
    const endDay = Number.parseInt(match[4] ?? '', 10)
    const maxDay = daysInMonth(today.year, today.month)
    if (
      !Number.isInteger(startDay) ||
      !Number.isInteger(endDay) ||
      startDay < 1 ||
      endDay > maxDay ||
      startDay > endDay
    ) {
      return NO_MATCH
    }
    const startISO = makeISO(today.year, today.month, startDay)
    const endISO = makeISO(today.year, today.month, endDay)
    if (!startISO || !endISO) return NO_MATCH
    return {
      matched: true,
      period: buildPeriod(
        'custom',
        startISO,
        endISO,
        explicitRangeLabel(startISO, endISO, todayISO),
        endISO < todayISO ? 'past' : defaultDirection,
      ),
    }
  }

  const firstMonth = startMonth ?? endMonth
  const lastMonth = endMonth ?? startMonth
  if (firstMonth === null || lastMonth === null) return { matched: true, period: null }

  const startDay = Number.parseInt(match[1] ?? '', 10)
  const endDay = Number.parseInt(match[4] ?? '', 10)
  const givenStartYear = match[3] ? Number.parseInt(match[3], 10) : null
  const givenEndYear = match[6] ? Number.parseInt(match[6], 10) : null
  const hasGivenYear = givenStartYear !== null || givenEndYear !== null

  let startYear: number
  let endYear: number
  if (givenStartYear === null && givenEndYear === null) {
    startYear = today.year
    endYear = today.year
  } else if (givenStartYear === null) {
    endYear = givenEndYear ?? today.year
    startYear = lastMonth < firstMonth ? endYear - 1 : endYear
  } else if (givenEndYear === null) {
    startYear = givenStartYear
    endYear = givenStartYear
  } else {
    startYear = givenStartYear
    endYear = givenEndYear
  }

  const startISO = makeISO(startYear, firstMonth, startDay)
  let endISO = makeISO(endYear, lastMonth, endDay)
  if (!startISO || !endISO) return { matched: true, period: null }

  if (daysBetweenISO(startISO, endISO) < 0) {
    if (hasGivenYear) return { matched: true, period: null }
    endISO = makeISO(endYear + 1, lastMonth, endDay)
    if (!endISO || daysBetweenISO(startISO, endISO) < 0) {
      return { matched: true, period: null }
    }
  }

  return {
    matched: true,
    period: buildPeriod(
      'custom',
      startISO,
      endISO,
      explicitRangeLabel(startISO, endISO, todayISO),
      defaultDirection,
    ),
  }
}

function parseNamedMonth(text: string, today: ISODateParts): PeriodMatch {
  const match = NAMED_MONTH_RE.exec(text)
  if (!match) return NO_MATCH

  const monthName = match[1]
  const month = monthName ? FULL_MONTHS[monthName] : undefined
  if (month === undefined) return NO_MATCH

  const explicitYear = match[2] ? Number.parseInt(match[2], 10) : null
  // «marzo del año pasado»: the generic heuristic would keep the current year
  // for any month already seen, so honour the explicit "last year" suffix.
  const monthAt = text.indexOf(monthName)
  const afterMonth = monthAt >= 0 ? text.slice(monthAt + monthName.length) : ''
  const lastYearSuffix = /^\s+(?:del\s+)?(?:el\s+)?ano\s+(?:pasado|anterior|previo)\b/.test(
    afterMonth,
  )
  const year =
    explicitYear ??
    (lastYearSuffix ? today.year - 1 : month <= today.month ? today.year : today.year - 1)
  const startISO = makeISO(year, month, 1)
  if (!startISO) return { matched: true, period: null }

  const isCurrentMonth = year === today.year && month === today.month
  let endISO: string | null
  let direction: QueryDirection

  if (isCurrentMonth) {
    endISO = makeISO(today.year, today.month, today.day)
    direction = 'current'
  } else {
    endISO = makeISO(year, month, daysInMonth(year, month))
    if (year < today.year || (year === today.year && month < today.month)) {
      direction = 'past'
    } else if (year === today.year && month === today.month) {
      direction = 'current'
    } else {
      direction = 'future'
    }
  }

  if (!endISO) return { matched: true, period: null }

  const name = spanishMonthName(year, month)
  if (!name) return { matched: true, period: null }
  const label = year === today.year ? name : `${name} ${year}`

  return {
    matched: true,
    period: buildPeriod('custom', startISO, endISO, label, direction),
  }
}

function parseNumberedDays(text: string, todayISO: string): PeriodMatch {
  const lastMatch = /\b(?:ultimos|ultimas)\s+(\d{1,3})\s+dias\b/.exec(text)
  if (lastMatch) {
    const days = Number.parseInt(lastMatch[1] ?? '', 10)
    if (!Number.isInteger(days) || days < 1 || days > 366) {
      return { matched: true, period: null }
    }
    const startISO = addDaysISO(todayISO, -(days - 1))
    const label = days === 1 ? 'Último 1 día' : `Últimos ${days} días`
    return { matched: true, period: buildPeriod('custom', startISO, todayISO, label, 'past') }
  }

  const lastWeeksMatch = /\b(?:ultimas|ultimos)\s+(\d{1,2})\s+semanas\b/.exec(text)
  if (lastWeeksMatch) {
    const weeks = Number.parseInt(lastWeeksMatch[1] ?? '', 10)
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) {
      return { matched: true, period: null }
    }
    const startISO = addDaysISO(todayISO, -(weeks * 7 - 1))
    const label = weeks === 1 ? 'Última semana' : `Últimas ${weeks} semanas`
    return { matched: true, period: buildPeriod('custom', startISO, todayISO, label, 'past') }
  }

  const lastMonthsMatch = /\b(?:ultimos|ultimas)\s+(\d{1,2})\s+meses\b/.exec(text)
  if (lastMonthsMatch) {
    const months = Number.parseInt(lastMonthsMatch[1] ?? '', 10)
    if (!Number.isInteger(months) || months < 1 || months > 24) {
      return { matched: true, period: null }
    }
    const todayParts = parseISODate(todayISO)
    if (!todayParts) return { matched: true, period: null }
    const totalMonths = todayParts.year * 12 + (todayParts.month - 1) - (months - 1)
    const startYear = Math.floor(totalMonths / 12)
    const startMonth = (totalMonths % 12) + 1
    const startISO = makeISO(startYear, startMonth, 1)
    if (!startISO) return { matched: true, period: null }
    const label = months === 1 ? 'Último mes' : `Últimos ${months} meses`
    return { matched: true, period: buildPeriod('custom', startISO, todayISO, label, 'past') }
  }

  const nextMatch = /\b(?:proximos|proximas)\s+(\d{1,3})\s+dias\b/.exec(text)
  if (nextMatch) {
    const days = Number.parseInt(nextMatch[1] ?? '', 10)
    if (!Number.isInteger(days) || days < 1 || days > 366) {
      return { matched: true, period: null }
    }
    const endISO = addDaysISO(todayISO, days - 1)
    const id = days === 7 ? 'next_7_days' : days === 30 ? 'next_30_days' : 'custom'
    const label = days === 1 ? 'Próximo 1 día' : `Próximos ${days} días`
    return { matched: true, period: buildPeriod(id, todayISO, endISO, label, 'future') }
  }

  return NO_MATCH
}

const WEEKDAY_NUMBERS: Record<string, number> = {
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  domingo: 7,
}

function isoWeekdayNumber(dateISO: string): number {
  const parts = parseISODate(dateISO)
  if (!parts) return 1
  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  return ((date.getUTCDay() + 6) % 7) + 1
}

function semimonthPeriod(
  today: ISODateParts,
  _todayISO: string,
  which: 'this' | 'last',
  defaultDirection: QueryDirection,
): PeriodMatch {
  const future = defaultDirection === 'future'
  let year = today.year
  let month = today.month
  let firstHalf: boolean
  if (which === 'this') {
    firstHalf = today.day <= 15
  } else if (today.day <= 15) {
    month = today.month === 1 ? 12 : today.month - 1
    year = today.month === 1 ? today.year - 1 : today.year
    firstHalf = false
  } else {
    firstHalf = true
  }
  const startDay = firstHalf ? 1 : 16
  const monthLastDay = daysInMonth(year, month)
  const endDay = firstHalf
    ? future || which === 'last'
      ? 15
      : today.day
    : future || which === 'last'
      ? monthLastDay
      : today.day
  const startISO = makeISO(year, month, startDay)
  const endISO = makeISO(year, month, which === 'this' && !future ? today.day : endDay)
  if (!startISO || !endISO) return { matched: true, period: null }
  return {
    matched: true,
    period: buildPeriod(
      which === 'this' ? 'this_semimonth' : 'last_semimonth',
      startISO,
      endISO,
      which === 'this' ? 'Esta quincena' : 'Quincena pasada',
      which === 'this' ? 'current' : 'past',
    ),
  }
}

function weekendPeriod(
  todayISO: string,
  which: 'this' | 'last',
  defaultDirection: QueryDirection,
): PeriodMatch {
  const mondayISO = startOfWeekISO(todayISO)
  const shift = which === 'last' ? -7 : 0
  const saturdayISO = addDaysISO(mondayISO, 5 + shift)
  const sundayISO = addDaysISO(mondayISO, 6 + shift)
  if (which === 'last') {
    return {
      matched: true,
      period: buildPeriod('last_weekend', saturdayISO, sundayISO, 'Fin de semana pasado', 'past'),
    }
  }
  if (todayISO < saturdayISO) {
    // Before this week's Saturday, a bare "el fin de semana" asks about the
    // weekend that already passed — the next one is only future when the
    // caller explicitly faces forward (defaultDirection === 'future').
    if (defaultDirection === 'future') {
      return {
        matched: true,
        period: buildPeriod('weekend', saturdayISO, sundayISO, 'Fin de semana', 'future'),
      }
    }
    return {
      matched: true,
      period: buildPeriod(
        'last_weekend',
        addDaysISO(saturdayISO, -7),
        addDaysISO(sundayISO, -7),
        'Fin de semana pasado',
        'past',
      ),
    }
  }
  const endISO = defaultDirection === 'future' ? sundayISO : todayISO
  return {
    matched: true,
    period: buildPeriod('weekend', saturdayISO, endISO, 'Fin de semana', 'current'),
  }
}

function sinceWeekdayPeriod(text: string, todayISO: string): PeriodMatch {
  const match =
    /desde\s+(?:el\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b(\s+pasado)?/.exec(
      text,
    )
  if (!match) return NO_MATCH
  const targetName = match[1] ?? ''
  const target = WEEKDAY_NUMBERS[targetName]
  if (target === undefined) return NO_MATCH
  const todayNumber = isoWeekdayNumber(todayISO)
  let delta = (todayNumber - target + 7) % 7
  if (delta === 0 && match[2] !== undefined) delta = 7
  const startISO = addDaysISO(todayISO, -delta)
  const label = targetName.charAt(0).toUpperCase() + targetName.slice(1)
  return {
    matched: true,
    period: buildPeriod(
      'custom',
      startISO,
      todayISO,
      'Desde el ' + label.toLowerCase(),
      delta === 0 ? 'current' : 'past',
    ),
  }
}
function parseFixedPeriod(
  text: string,
  today: ISODateParts,
  todayISO: string,
  defaultDirection: QueryDirection = 'current',
): PeriodMatch {
  if (/\besta\s+quincena\b/.test(text)) {
    return semimonthPeriod(today, todayISO, 'this', defaultDirection)
  }

  if (/\b(?:la\s+)?quincena\s+(?:pasada|anterior|previa)\b/.test(text)) {
    return semimonthPeriod(today, todayISO, 'last', defaultDirection)
  }

  if (/\bfin\s+de\s+semana\b/.test(text)) {
    const lastWeekend =
      /\b(?:fin de semana (?:pasado|anterior|previo)|ultimo fin de semana)\b/.test(text)
    return weekendPeriod(todayISO, lastWeekend ? 'last' : 'this', defaultDirection)
  }

  const sinceWeekday = sinceWeekdayPeriod(text, todayISO)
  if (sinceWeekday.matched) return sinceWeekday

  if (/\bmes\s+antepasado\b/.test(text) || /\bhace\s+dos\s+meses\b/.test(text)) {
    const year = today.month <= 2 ? today.year - 1 : today.year
    const month = today.month <= 2 ? today.month + 10 : today.month - 2
    const startISO = makeISO(year, month, 1)
    if (!startISO) return { matched: true, period: null }
    const endISO = clampDayOfMonth(year, month, 31)
    return {
      matched: true,
      period: buildPeriod('month_before_last', startISO, endISO, 'Mes antepasado', 'past'),
    }
  }

  if (
    /\b(?:el\s+)?(?:proximo|siguiente)\s+mes\b/.test(text) ||
    /\bmes\s+que\s+viene\b/.test(text)
  ) {
    const year = today.month === 12 ? today.year + 1 : today.year
    const month = today.month === 12 ? 1 : today.month + 1
    const startISO = makeISO(year, month, 1)
    if (!startISO) return { matched: true, period: null }
    const endISO = clampDayOfMonth(year, month, 31)
    return {
      matched: true,
      period: buildPeriod('next_month', startISO, endISO, 'Próximo mes', 'future'),
    }
  }

  if (
    /\b(?:la\s+)?(?:proxima|siguiente)\s+semana\b/.test(text) ||
    /\bsemana\s+que\s+viene\b/.test(text)
  ) {
    const mondayISO = startOfWeekISO(todayISO)
    const startISO = addDaysISO(mondayISO, 7)
    const endISO = addDaysISO(mondayISO, 13)
    return {
      matched: true,
      period: buildPeriod('next_week', startISO, endISO, 'Próxima semana', 'future'),
    }
  }
  if (/\b(?:anteayer|antier)\b/.test(text)) {
    const dayBeforeYesterdayISO = addDaysISO(todayISO, -2)
    return {
      matched: true,
      period: buildPeriod(
        'custom',
        dayBeforeYesterdayISO,
        dayBeforeYesterdayISO,
        'Anteayer',
        'past',
      ),
    }
  }

  if (/\bsemana\s+antepasada\b/.test(text) || /\bhace\s+(?:dos|2)\s+semanas\b/.test(text)) {
    const mondayISO = startOfWeekISO(todayISO)
    const startISO = addDaysISO(mondayISO, -14)
    const endISO = addDaysISO(mondayISO, -8)
    return {
      matched: true,
      period: buildPeriod('custom', startISO, endISO, 'Semana antepasada', 'past'),
    }
  }

  if (/\bayer\b/.test(text)) {
    const yesterdayISO = addDaysISO(todayISO, -1)
    return {
      matched: true,
      period: buildPeriod('yesterday', yesterdayISO, yesterdayISO, 'Ayer', 'past'),
    }
  }

  if (/\bhoy\b/.test(text)) {
    return {
      matched: true,
      period: buildPeriod('today', todayISO, todayISO, 'Hoy', 'current'),
    }
  }

  if (
    /\b(?:la\s+)?semana\s+(?:pasada|anterior|previa)\b/.test(text) ||
    /\b(?:la\s+)?ultima\s+semana\b/.test(text)
  ) {
    const mondayISO = startOfWeekISO(todayISO)
    const startISO = addDaysISO(mondayISO, -7)
    const endISO = addDaysISO(mondayISO, -1)
    return {
      matched: true,
      period: buildPeriod('last_week', startISO, endISO, 'Semana pasada', 'past'),
    }
  }

  if (/\besta\s+semana\b/.test(text)) {
    const startISO = startOfWeekISO(todayISO)
    // Future-facing queries ("qué pagos vienen esta semana") keep the whole
    // week instead of truncating it at today.
    const endISO = defaultDirection === 'future' ? addDaysISO(startISO, 6) : todayISO
    return {
      matched: true,
      period: buildPeriod('this_week', startISO, endISO, 'Esta semana', 'current'),
    }
  }

  if (
    /\b(?:el\s+)?mes\s+(?:pasado|anterior|previo)\b/.test(text) ||
    /\b(?:el\s+)?ultimo\s+mes\b/.test(text)
  ) {
    const previousYear = today.month === 1 ? today.year - 1 : today.year
    const previousMonth = today.month === 1 ? 12 : today.month - 1
    const startISO = makeISO(previousYear, previousMonth, 1)
    if (!startISO) return { matched: true, period: null }
    const endISO = clampDayOfMonth(previousYear, previousMonth, 31)
    return {
      matched: true,
      period: buildPeriod('last_month', startISO, endISO, 'Mes pasado', 'past'),
    }
  }

  if (/\beste\s+mes\b/.test(text)) {
    const startISO = makeISO(today.year, today.month, 1)
    if (!startISO) return { matched: true, period: null }
    return {
      matched: true,
      period: buildPeriod('this_month', startISO, todayISO, 'Este mes', 'current'),
    }
  }

  if (
    /\b(?:el\s+)?ano\s+(?:pasado|anterior|previo)\b/.test(text) ||
    /\b(?:el\s+)?ultimo\s+ano\b/.test(text)
  ) {
    const previousYear = today.year - 1
    const startISO = makeISO(previousYear, 1, 1)
    const endISO = makeISO(previousYear, 12, 31)
    if (!startISO || !endISO) return { matched: true, period: null }
    return {
      matched: true,
      period: buildPeriod('last_year', startISO, endISO, 'Año pasado', 'past'),
    }
  }

  if (/\beste\s+ano\b/.test(text)) {
    const startISO = makeISO(today.year, 1, 1)
    if (!startISO) return { matched: true, period: null }
    return {
      matched: true,
      period: buildPeriod('this_year', startISO, todayISO, 'Este año', 'current'),
    }
  }

  if (/\b(?:todo|historial)\b/.test(text) || /\bdesde\s+siempre\b/.test(text)) {
    return {
      matched: true,
      period: buildPeriod('all_time', '0001-01-01', todayISO, 'Todo el historial', 'past'),
    }
  }

  return NO_MATCH
}

/**
 * Parses a natural-language period. Returns null when the text does not
 * express a period; the caller then applies its default period.
 */
export function parseQueryPeriod(
  text: string,
  todayISO: string,
  defaultDirection: QueryDirection = 'current',
  alreadyNormalized = false,
): QueryPeriod | null {
  const today = parseISODate(todayISO)
  if (!today) return null

  const normalized = (alreadyNormalized ? text : normalizeText(text))
    .replace(/\bfinde (?:de )?mes\b/g, 'fin de mes')
    .replace(/\bfinde\b/g, 'fin de semana')
    .replace(/\bhasta (?:el |este )?domingo\b/g, (phrase) =>
      defaultDirection === 'future' ? 'hasta el fin de semana' : phrase,
    )
  if (normalized === '') return null

  const explicit = parseExplicitRange(normalized, today, todayISO, defaultDirection)
  if (explicit.matched) return explicit.period

  const firstHalf = /\bdel? 1 al 15\b/.test(normalized)
  if (firstHalf || /\bdel? 16 (?:a|al|hasta) (?:el )?fin de mes\b/.test(normalized)) {
    const startISO = todayISO.slice(0, 8) + (firstHalf ? '01' : '16')
    const endISO =
      todayISO.slice(0, 8) + (firstHalf ? '15' : String(daysInMonth(today.year, today.month)))
    return buildPeriod(
      'custom',
      startISO,
      endISO,
      explicitRangeLabel(startISO, endISO, todayISO),
      defaultDirection,
    )
  }

  const namedMonth = parseNamedMonth(normalized, today)
  if (namedMonth.matched) return namedMonth.period

  const numberedDays = parseNumberedDays(normalized, todayISO)
  if (numberedDays.matched) return numberedDays.period

  const fixed = parseFixedPeriod(normalized, today, todayISO, defaultDirection)
  if (fixed.matched) return fixed.period

  return null
}
