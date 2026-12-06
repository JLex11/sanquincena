import { addDaysISO, clampDayOfMonth, daysBetweenISO, daysInMonth } from '../format'
import type { DateEntity, DatePrecision } from './types'

const MONTH_NAMES: Record<string, number> = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sep: 9,
  set: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
}

const WEEKDAYS: Record<string, number> = {
  lunes: 0,
  martes: 1,
  miercoles: 2,
  jueves: 3,
  viernes: 4,
  sabado: 5,
  domingo: 6,
}

const RELATIVE_WORDS: Record<string, number> = {
  hoy: 0,
  ayer: -1,
  anteayer: -2,
  antier: -2,
  manana: 1,
  'pasado manana': 2,
}

// Longest names first so "marzo" wins over "mar".
const MONTH_PATTERN = `(${Object.keys(MONTH_NAMES)
  .sort((a, b) => b.length - a.length)
  .join('|')})`
const WEEKDAY_PATTERN = `(${Object.keys(WEEKDAYS).join('|')})`

// 2024-01-01 was a Monday. Used as an anchor instead of the system clock.
const REFERENCE_MONDAY_ISO = '2024-01-01'

interface ResolvedDate {
  dateISO: string
  precision: DatePrecision
}

interface DateCandidate extends ResolvedDate {
  start: number
  end: number
}

type Resolver = (match: RegExpExecArray, todayISO: string, text: string) => ResolvedDate | null

interface DatePattern {
  regex: RegExp
  resolve: Resolver
}

function isoParts(dateISO: string): { year: number; month: number; day: number } {
  return {
    year: Number(dateISO.slice(0, 4)),
    month: Number(dateISO.slice(5, 7)),
    day: Number(dateISO.slice(8, 10)),
  }
}

function toISO(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  if (!Number.isInteger(day) || day < 1) return null
  return clampDayOfMonth(year, month, day)
}

function addMonthsISO(dateISO: string, months: number): string {
  const { year, month, day } = isoParts(dateISO)
  const total = year * 12 + (month - 1) + months
  const nextYear = Math.floor(total / 12)
  const nextMonth = (total % 12) + 1
  return clampDayOfMonth(nextYear, nextMonth, day)
}

function weekdayIndex(dateISO: string): number {
  const diff = daysBetweenISO(REFERENCE_MONDAY_ISO, dateISO)
  return ((diff % 7) + 7) % 7
}

function resolveWeekday(
  modifier: string | undefined,
  name: string,
  todayISO: string,
  pastModifier?: string,
): ResolvedDate | null {
  const target = WEEKDAYS[name]
  if (target === undefined) return null
  const current = weekdayIndex(todayISO)
  if (pastModifier !== undefined) {
    const back = (current - target + 7) % 7 || 7
    return { dateISO: addDaysISO(todayISO, -back), precision: 'weekday' }
  }
  if (modifier === 'este') {
    return { dateISO: addDaysISO(todayISO, target - current), precision: 'weekday' }
  }
  const delta = (target - current + 7) % 7 || 7
  return { dateISO: addDaysISO(todayISO, delta), precision: 'weekday' }
}

function resolveDayOfMonth(dayText: string, todayISO: string): ResolvedDate | null {
  const day = Number(dayText)
  if (!Number.isInteger(day) || day < 1 || day > 31) return null

  const { year, month, day: todayDay } = isoParts(todayISO)
  const monthOffset = day >= todayDay ? 0 : 1
  const total = year * 12 + (month - 1) + monthOffset
  const targetYear = Math.floor(total / 12)
  const targetMonth = (total % 12) + 1

  const dateISO = toISO(targetYear, targetMonth, day)
  if (!dateISO) return null
  return { dateISO, precision: 'day_of_month' }
}

function nearestISO(candidates: readonly (string | null)[], todayISO: string): string | null {
  let best: string | null = null
  let bestDistance = Number.POSITIVE_INFINITY

  for (const candidate of candidates) {
    if (!candidate) continue
    const distance = Math.abs(daysBetweenISO(candidate, todayISO))
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    } else if (distance === bestDistance && candidate > todayISO) {
      best = candidate
    }
  }

  return best
}

function resolveMonthDay(
  dayText: string,
  monthName: string,
  yearText: string | undefined,
  todayISO: string,
): ResolvedDate | null {
  const month = MONTH_NAMES[monthName]
  const day = Number(dayText)
  if (month === undefined) return null
  if (!Number.isInteger(day) || day < 1 || day > 31) return null

  if (yearText !== undefined) {
    const dateISO = toISO(Number(yearText), month, day)
    return dateISO ? { dateISO, precision: 'exact' } : null
  }

  const { year } = isoParts(todayISO)
  const dateISO = nearestISO(
    [toISO(year - 1, month, day), toISO(year, month, day), toISO(year + 1, month, day)],
    todayISO,
  )
  return dateISO ? { dateISO, precision: 'exact' } : null
}

function resolveNumeric(
  dayText: string,
  monthText: string,
  yearText: string | undefined,
  match: RegExpExecArray,
  todayISO: string,
  text: string,
): ResolvedDate | null {
  const day = Number(dayText)
  const month = Number(monthText)
  if (!Number.isInteger(day) || day < 1 || day > 31) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null

  if (yearText !== undefined) {
    const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
    const dateISO = toISO(year, month, day)
    return dateISO ? { dateISO, precision: 'exact' } : null
  }

  // A trailing slash means the year was malformed (for example 15/12/2).
  if (text[match.index + match[0].length] === '/') return null

  const { year } = isoParts(todayISO)
  const dateISO = nearestISO(
    [toISO(year - 1, month, day), toISO(year, month, day), toISO(year + 1, month, day)],
    todayISO,
  )
  return dateISO ? { dateISO, precision: 'exact' } : null
}

const PATTERNS: DatePattern[] = [
  {
    regex: /pasado\s+manana|anteayer|antier|ayer|manana|hoy/g,
    resolve: (match, todayISO) => {
      const offset = RELATIVE_WORDS[match[0]]
      if (offset === undefined) return null
      return { dateISO: addDaysISO(todayISO, offset), precision: 'relative' }
    },
  },
  {
    regex: /hace\s+(\d+)\s+(dias?|semanas?|mes(?:es)?)/g,
    resolve: (match, todayISO) => {
      const amount = Number(match[1])
      const unit = match[2] ?? ''
      if (!Number.isInteger(amount) || amount < 0) return null
      if (unit.startsWith('dia')) {
        return { dateISO: addDaysISO(todayISO, -amount), precision: 'relative' }
      }
      if (unit.startsWith('semana')) {
        return { dateISO: addDaysISO(todayISO, -amount * 7), precision: 'relative' }
      }
      return { dateISO: addMonthsISO(todayISO, -amount), precision: 'relative' }
    },
  },
  {
    regex: /(?:en|dentro\s+de)\s+(\d+)\s+(dias?|semanas?|mes(?:es)?)/g,
    resolve: (match, todayISO) => {
      const amount = Number(match[1])
      const unit = match[2] ?? ''
      if (!Number.isInteger(amount) || amount < 0) return null
      if (unit.startsWith('dia')) {
        return { dateISO: addDaysISO(todayISO, amount), precision: 'relative' }
      }
      if (unit.startsWith('semana')) {
        return { dateISO: addDaysISO(todayISO, amount * 7), precision: 'relative' }
      }
      return { dateISO: addMonthsISO(todayISO, amount), precision: 'relative' }
    },
  },
  {
    regex: /(?:a\s+)?fin\s+(?:de|del)\s+mes/g,
    resolve: (_match, todayISO) => {
      const { year, month } = isoParts(todayISO)
      return {
        dateISO: clampDayOfMonth(year, month, daysInMonth(year, month)),
        precision: 'exact',
      }
    },
  },
  {
    regex: new RegExp(
      `(?:(el\\s+proximo|proximo|el|este)\\s+)?${WEEKDAY_PATTERN}(?:\\s+(pasado|pasada))?`,
      'g',
    ),
    resolve: (match, todayISO) => resolveWeekday(match[1], match[2] ?? '', todayISO, match[3]),
  },
  {
    regex: /el\s+(?:dia\s+)?(\d{1,2})/g,
    resolve: (match, todayISO) => resolveDayOfMonth(match[1] ?? '', todayISO),
  },
  {
    regex: new RegExp(
      `(?:el\\s+(?:dia\\s+)?)?(\\d{1,2})\\s+de\\s+${MONTH_PATTERN}\\s+de\\s+(\\d{4})`,
      'g',
    ),
    resolve: (match, todayISO) =>
      resolveMonthDay(match[1] ?? '', match[2] ?? '', match[3], todayISO),
  },
  {
    regex: new RegExp(`(?:el\\s+(?:dia\\s+)?)?(\\d{1,2})\\s+de\\s+${MONTH_PATTERN}`, 'g'),
    resolve: (match, todayISO) =>
      resolveMonthDay(match[1] ?? '', match[2] ?? '', undefined, todayISO),
  },
  {
    regex: new RegExp(`(?:el\\s+(?:dia\\s+)?)?(\\d{1,2})\\s+${MONTH_PATTERN}`, 'g'),
    resolve: (match, todayISO) =>
      resolveMonthDay(match[1] ?? '', match[2] ?? '', undefined, todayISO),
  },
  {
    regex: /(?:el\s+(?:dia\s+)?)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?/g,
    resolve: (match, todayISO, text) =>
      resolveNumeric(match[1] ?? '', match[2] ?? '', match[3], match, todayISO, text),
  },
]

function isWordBounded(text: string, start: number, end: number): boolean {
  const before = start === 0 ? '' : text[start - 1]
  const after = end >= text.length ? '' : text[end]
  return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)
}

function collectCandidates(text: string, todayISO: string): DateCandidate[] {
  const found: DateCandidate[] = []

  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0
    let match = pattern.regex.exec(text)
    while (match !== null) {
      const start = match.index
      const end = start + match[0].length
      if (isWordBounded(text, start, end)) {
        const resolved = pattern.resolve(match, todayISO, text)
        if (resolved) found.push({ start, end, ...resolved })
      }
      match = pattern.regex.exec(text)
    }
  }

  return found
}

/**
 * Extracts date mentions from already normalized text. Spans are indices into
 * `text`, with an exclusive end. Only `todayISO` is used as "now".
 */
export function parseDates(text: string, todayISO: string): DateEntity[] {
  const candidates = collectCandidates(text, todayISO)

  // Longest match wins; ties resolve left to right. Greedy selection guarantees
  // no overlapping entities.
  candidates.sort((a, b) => {
    const lengthDelta = b.end - b.start - (a.end - a.start)
    return lengthDelta !== 0 ? lengthDelta : a.start - b.start
  })

  const selected: DateCandidate[] = []
  for (const candidate of candidates) {
    const overlaps = selected.some(
      (chosen) => candidate.start < chosen.end && candidate.end > chosen.start,
    )
    if (!overlaps) selected.push(candidate)
  }

  selected.sort((a, b) => a.start - b.start)

  return selected.map((candidate) => ({
    start: candidate.start,
    end: candidate.end,
    dateISO: candidate.dateISO,
    raw: text.slice(candidate.start, candidate.end),
    precision: candidate.precision,
  }))
}
