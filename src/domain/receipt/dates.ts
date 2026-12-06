import { addDaysISO, daysInMonth } from '../format'
import { isValidISODate } from '../inbox/dates'
import { repairNumericOcr } from './text'

const MONTHS: Record<string, number> = {
  ene: 1,
  enero: 1,
  feb: 2,
  febrero: 2,
  mar: 3,
  marzo: 3,
  abr: 4,
  abril: 4,
  may: 5,
  mayo: 5,
  jun: 6,
  junio: 6,
  jul: 7,
  julio: 7,
  ago: 8,
  agosto: 8,
  sep: 9,
  septiembre: 9,
  setiembre: 9,
  oct: 10,
  octubre: 10,
  nov: 11,
  noviembre: 11,
  dic: 12,
  diciembre: 12,
}

const MONTH_PATTERN = Object.keys(MONTHS)
  .sort((left, right) => right.length - left.length)
  .join('|')

export interface DocumentDate {
  dateISO: string
  lineIndex?: number
  source: 'document' | 'received'
  ambiguous: boolean
}

interface Candidate {
  dateISO: string
  lineIndex: number
  ambiguous: boolean
  score: number
}

function toISO(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null
  if (!Number.isInteger(month) || month < 1 || month > 12) return null
  if (!Number.isInteger(day) || day < 1) return null
  if (day > daysInMonth(year, month)) return null
  const iso = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`
  return isValidISODate(iso) ? iso : null
}

function fullYear(value: string): number {
  const parsed = Number.parseInt(value, 10)
  return value.length <= 2 ? 2000 + parsed : parsed
}

function scoreForLine(line: string, index: number, total: number, lowered?: string): number {
  const folded = lowered ?? line.toLowerCase()
  const labelBonus = /\b(fecha|expedici[oó]n|date|emitida|emisi[oó]n)\b/.test(folded) ? 3 : 0
  const bottomPenalty = total > 1 ? index / (total - 1) : 0
  // Due/payment dates are metadata, not the date the money moved.
  const metadataPenalty =
    /\b(limite|vence|vencimiento|pago\s+hasta|proximo\s+pago|fecha\s+de\s+pago|check[- ]?in|check[- ]?out|periodo|vigencia)\b/.test(
      folded,
    )
      ? 4
      : 0
  return labelBonus + 1 - bottomPenalty - metadataPenalty
}

function collect(line: string, index: number, score: number): Candidate[] {
  const repaired = repairNumericOcr(line)
  const candidates: Candidate[] = []

  for (const match of repaired.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) {
    const year = fullYear(match[1] ?? '')
    const month = Number.parseInt(match[2] ?? '', 10)
    const day = Number.parseInt(match[3] ?? '', 10)
    const iso = toISO(year, month, day)
    if (iso) candidates.push({ dateISO: iso, lineIndex: index, ambiguous: false, score })
  }

  for (const match of repaired.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/g)) {
    const first = Number.parseInt(match[1] ?? '', 10)
    const second = Number.parseInt(match[2] ?? '', 10)
    const year = fullYear(match[3] ?? '')

    let day = first
    let month = second
    // Colombia writes dd/mm; keep that interpretation without flagging it.
    let ambiguous = false
    if (first > 12 && second <= 12) {
      day = first
      month = second
      ambiguous = false
    } else if (second > 12 && first <= 12) {
      day = second
      month = first
      ambiguous = false
    }

    const iso = toISO(year, month, day)
    if (iso) candidates.push({ dateISO: iso, lineIndex: index, ambiguous, score })
  }

  for (const match of repaired.matchAll(
    new RegExp(`\\b(\\d{1,2})\\s+(?:de\\s+)?(${MONTH_PATTERN})\\s+(?:de\\s+)?(\\d{2,4})\\b`, 'gi'),
  )) {
    const day = Number.parseInt(match[1] ?? '', 10)
    const month = MONTHS[(match[2] ?? '').toLowerCase()]
    const year = fullYear(match[3] ?? '')
    if (month === undefined) continue
    const iso = toISO(year, month, day)
    if (iso) candidates.push({ dateISO: iso, lineIndex: index, ambiguous: false, score })
  }

  return candidates
}

export function extractDocumentDate(
  lines: readonly string[],
  receivedAtISO: string,
  todayISO: string,
  loweredLines?: readonly string[],
): DocumentDate {
  const candidates: Candidate[] = []
  lines.forEach((line, index) => {
    candidates.push(
      ...collect(line, index, scoreForLine(line, index, lines.length, loweredLines?.[index])),
    )
  })

  candidates.sort((left, right) => right.score - left.score)
  const chosen = candidates[0]
  if (chosen !== undefined) {
    return {
      dateISO: chosen.dateISO,
      lineIndex: chosen.lineIndex,
      source: 'document',
      ambiguous: chosen.ambiguous,
    }
  }

  const received = receivedAtISO.slice(0, 10)
  const fallback = isValidISODate(received)
    ? received
    : isValidISODate(todayISO)
      ? todayISO
      : '1970-01-01'
  return { dateISO: fallback, source: 'received', ambiguous: false }
}

export function isFutureDate(dateISO: string, todayISO: string): boolean {
  return dateISO > addDaysISO(todayISO, 1)
}
