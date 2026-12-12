export interface FormatCopOptions {
  signed?: boolean
  compact?: boolean
}

export type SpanishDateStyle = 'short' | 'medium' | 'monthYear'

const SHORT_MONTHS_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const

const FULL_MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function pad4(n: number): string {
  if (n < 10) return `000${n}`
  if (n < 100) return `00${n}`
  if (n < 1000) return `0${n}`
  return String(n)
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

function daysInMonthValue(year: number, month1to12: number): number {
  if (month1to12 === 2) return isLeapYear(year) ? 29 : 28
  if (month1to12 === 4 || month1to12 === 6 || month1to12 === 9 || month1to12 === 11) return 30
  return 31
}

/** Days since 1970-01-01 in the proleptic Gregorian calendar (Howard Hinnant's algorithm). */
function isoDayNumber(year: number, month1to12: number, day: number): number {
  const adjustedYear = month1to12 <= 2 ? year - 1 : year
  const era = Math.floor(adjustedYear / 400)
  const yearOfEra = adjustedYear - era * 400
  const dayOfYear = Math.floor((153 * (month1to12 + (month1to12 > 2 ? -3 : 9)) + 2) / 5) + day - 1
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

function isoPartsFromDayNumber(value: number): { year: number; month: number; day: number } {
  const shifted = value + 719468
  const era = Math.floor(shifted / 146097)
  const dayOfEra = shifted - era * 146097
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  )
  const year = yearOfEra + era * 400
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const monthPart = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1
  const month = monthPart + (monthPart < 10 ? 3 : -9)
  return { year: year + (month <= 2 ? 1 : 0), month, day }
}

function formatThousandsDigits(digits: string): string {
  if (digits.length <= 3) return digits
  // Manual grouping avoids a regex replace on every rendered amount.
  const firstGroup = digits.length % 3 || 3
  let out = digits.slice(0, firstGroup)
  for (let index = firstGroup; index < digits.length; index += 3) {
    out += `.${digits.slice(index, index + 3)}`
  }
  return out
}

export function formatCOP(amount: number, options?: FormatCopOptions): string {
  const finite = Number.isFinite(amount) ? amount : 0
  const rounded = Math.round(finite)
  const normalized = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded

  const sign = normalized < 0 ? '-' : options?.signed && normalized > 0 ? '+' : ''
  const abs = Math.abs(normalized)

  if (options?.compact) {
    if (abs >= 1_000_000_000) {
      const billions = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')
      return `${sign}$${billions}MM`
    }
    if (abs >= 1_000_000) {
      const millionsNum = Number((abs / 1_000_000).toFixed(1))
      if (millionsNum >= 1000) {
        return `${sign}$1MM`
      }
      const millions = millionsNum.toFixed(1).replace(/\.0$/, '').replace('.', ',')
      return `${sign}$${millions}M`
    }
    if (abs >= 1_000) {
      const thousands = Math.round(abs / 1_000)
      if (thousands >= 1_000) {
        return `${sign}$1M`
      }
      return `${sign}$${thousands}K`
    }
    return `${sign}$${abs}`
  }

  return `${sign}$${formatThousandsDigits(String(abs))}`
}

export function applyCopTextEdit(
  previousText: string,
  proposedText: string,
  maxDigits = 12,
): string {
  if (proposedText === '') return ''

  const safeMaxDigits = Math.max(1, Math.trunc(maxDigits))
  const prevDigits = previousText.replace(/\D/g, '')
  let nextDigits = proposedText.replace(/\D/g, '')

  // When backspacing immediately after a '.' separator, the native edit removes '.'
  // without removing a digit; drop the digit preceding that '.' so deletion never stalls.
  if (
    proposedText.length === previousText.length - 1 &&
    prevDigits.length > 0 &&
    nextDigits === prevDigits
  ) {
    let diffIdx = 0
    while (diffIdx < proposedText.length && previousText[diffIdx] === proposedText[diffIdx]) {
      diffIdx += 1
    }
    if (previousText[diffIdx] === '.') {
      const digitsBeforeDot = previousText.slice(0, diffIdx).replace(/\D/g, '').length
      if (digitsBeforeDot > 0) {
        nextDigits = prevDigits.slice(0, digitsBeforeDot - 1) + prevDigits.slice(digitsBeforeDot)
      }
    }
  }

  if (nextDigits === '') return ''

  const collapsed = nextDigits.replace(/^0+(?=\d)/, '')
  if (collapsed.length === 0) return ''

  if (prevDigits.length >= safeMaxDigits && collapsed.length > safeMaxDigits) {
    return previousText
  }

  const capped = collapsed.slice(0, safeMaxDigits)
  return formatThousandsDigits(capped)
}

export function parseCopDigits(formatted: string): number {
  const digits = formatted.replace(/\D/g, '')
  if (digits === '') return 0
  const parsed = Number.parseInt(digits, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

export function daysInMonth(year: number, month1to12: number): number {
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    throw new RangeError(`Invalid year: ${year}`)
  }
  if (!Number.isInteger(month1to12) || month1to12 < 1 || month1to12 > 12) {
    throw new RangeError(`Invalid month (1-12): ${month1to12}`)
  }
  return daysInMonthValue(year, month1to12)
}

function parseISOParts(dateISO: string): {
  year: number
  month: number
  day: number
} {
  // ASCII shape check (YYYY-MM-DD) without a RegExp: four digits, dash, two
  // digits, dash, two digits.
  const invalidFormat = () => {
    throw new RangeError(`Invalid ISO date "${dateISO}". Expected YYYY-MM-DD.`)
  }
  if (typeof dateISO !== 'string' || dateISO.length !== 10) invalidFormat()
  if (dateISO.charCodeAt(4) !== 45 || dateISO.charCodeAt(7) !== 45) invalidFormat()
  for (const position of [0, 1, 2, 3, 5, 6, 8, 9]) {
    const code = dateISO.charCodeAt(position)
    if (code < 48 || code > 57) invalidFormat()
  }
  const digit = (position: number) => dateISO.charCodeAt(position) - 48
  const year = digit(0) * 1000 + digit(1) * 100 + digit(2) * 10 + digit(3)
  const month = digit(5) * 10 + digit(6)
  const day = digit(8) * 10 + digit(9)

  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid month in ISO date "${dateISO}".`)
  }
  const maxDay = daysInMonth(year, month)
  if (day < 1 || day > maxDay) {
    throw new RangeError(`Invalid day in ISO date "${dateISO}".`)
  }
  return { year, month, day }
}

export function todayISODate(now: Date = new Date()): string {
  if (Number.isNaN(now.getTime())) {
    throw new RangeError('Invalid Date passed to todayISODate.')
  }
  return `${pad4(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function addDaysISO(dateISO: string, days: number): string {
  if (!Number.isFinite(days)) {
    throw new RangeError(`Invalid days delta: ${days}`)
  }
  const { year, month, day } = parseISOParts(dateISO)
  const next = isoPartsFromDayNumber(isoDayNumber(year, month, day) + Math.trunc(days))
  return `${pad4(next.year)}-${pad2(next.month)}-${pad2(next.day)}`
}

export function daysBetweenISO(startISO: string, endISO: string): number {
  const start = parseISOParts(startISO)
  const end = parseISOParts(endISO)
  return (
    isoDayNumber(end.year, end.month, end.day) - isoDayNumber(start.year, start.month, start.day)
  )
}

export function clampDayOfMonth(year: number, month1to12: number, day: number): string {
  if (!Number.isFinite(day)) {
    throw new RangeError(`Invalid day: ${day}`)
  }
  const maxDay = daysInMonth(year, month1to12)
  const clamped = Math.min(Math.max(Math.trunc(day), 1), maxDay)
  return `${pad4(year)}-${pad2(month1to12)}-${pad2(clamped)}`
}

export function formatSpanishDate(dateISO: string, style: SpanishDateStyle = 'medium'): string {
  const { year, month, day } = parseISOParts(dateISO)
  if (style === 'short') {
    return `${pad2(day)} ${SHORT_MONTHS_ES[month - 1]}`
  }
  if (style === 'monthYear') {
    return `${FULL_MONTHS_ES[month - 1]} ${year}`
  }
  return `${day} ${SHORT_MONTHS_ES[month - 1]} ${year}`
}
/** Number of calendar days from a date up to the same date next year. */
export function daysInTwelveMonthHorizon(startDateISO: string): number {
  daysBetweenISO(startDateISO, startDateISO)
  const [year, month, day] = startDateISO.split('-').map(Number)
  const nextYear = clampDayOfMonth(year! + 1, month!, day!)
  return daysBetweenISO(startDateISO, nextYear)
}
