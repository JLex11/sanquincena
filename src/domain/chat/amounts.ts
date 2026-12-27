import { type NormalizedToken, tokenizeNormalized } from './normalize'
import type { AmountEntity } from './types'

interface AmountCandidate {
  start: number
  end: number
  value: number
  ambiguous: boolean
}

interface ParsedWords {
  value: number
  next: number
}

const MAX_SPELLED_AMOUNT = 999_999_999

const ONES: Record<string, number> = {
  cero: 0,
  uno: 1,
  un: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiuno: 21,
  veintiun: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
}

const TENS: Record<string, number> = {
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
}

const HUNDREDS: Record<string, number> = {
  cien: 100,
  ciento: 100,
  doscientos: 200,
  trescientos: 300,
  cuatrocientos: 400,
  quinientos: 500,
  seiscientos: 600,
  setecientos: 700,
  ochocientos: 800,
  novecientos: 900,
}

const MAGNITUDES: Record<string, number> = {
  k: 1_000,
  mil: 1_000,
  luca: 1_000,
  lucas: 1_000,
  luquita: 1_000,
  luquitas: 1_000,
  m: 1_000_000,
  millon: 1_000_000,
  millones: 1_000_000,
  palo: 1_000_000,
  palos: 1_000_000,
  mm: 1_000_000_000,
}

const WORD_ONLY_RE = /^[a-z]+$/
const BARE_INTEGER_RE = /^\d+$/
const NUMERIC_AMOUNT_RE =
  /(?<![a-z0-9])(\$ ?)?(\d+(?:[.,]\d+)*)(?: ?(millones|millon|mil|palos|palo|luquitas|luquita|lucas|luca|mm|m|k)( y medi[oa])?)?(?![a-z0-9])/g

function isThousandsGrouped(part: string, separator: '.' | ','): boolean {
  const groups = part.split(separator)
  return (
    groups.length > 1 &&
    groups[0] !== undefined &&
    groups[0].length >= 1 &&
    groups[0].length <= 3 &&
    groups.slice(1).every((group) => /^\d{3}$/.test(group))
  )
}

function parseNumericValue(body: string): number | null {
  const hasComma = body.includes(',')
  const hasDot = body.includes('.')

  // Both separators present: the rightmost separator is the decimal point
  // ("1,750,000.50" US format vs "1.750.000,50" COP/EU format).
  if (hasComma && hasDot) {
    const lastComma = body.lastIndexOf(',')
    const lastDot = body.lastIndexOf('.')
    const decimalSep = lastDot > lastComma ? '.' : ','
    const thousandsSep = decimalSep === '.' ? ',' : '.'
    const splitIndex = Math.max(lastComma, lastDot)
    const intPart = body.slice(0, splitIndex)
    const fracPart = body.slice(splitIndex + 1)
    if (!/^\d+$/.test(fracPart)) return null
    if (!isThousandsGrouped(intPart, thousandsSep)) return null
    return Number(`${intPart.replaceAll(thousandsSep, '')}.${fracPart}`)
  }

  // Only commas: "50,000" / "1,200,000" are thousands separators; "1,5" / "1,25" are decimals.
  if (hasComma) {
    if (isThousandsGrouped(body, ',')) {
      return Number(body.replaceAll(',', ''))
    }
    const parts = body.split(',')
    if (parts.length === 2 && /^\d+$/.test(parts[0]!) && /^\d+$/.test(parts[1]!)) {
      return Number(`${parts[0]}.${parts[1]}`)
    }
    return null
  }

  // Only dots: "50.000" / "1.200.000" are thousands separators; "1.5" / "2.5" are decimals.
  if (hasDot) {
    if (isThousandsGrouped(body, '.')) {
      return Number(body.replaceAll('.', ''))
    }
    const parts = body.split('.')
    if (parts.length === 2 && /^\d+$/.test(parts[0]!) && /^\d+$/.test(parts[1]!)) {
      return Number(`${parts[0]}.${parts[1]}`)
    }
    // Malformed groups such as 1.2.3 are not a COP amount.
    return null
  }

  const value = Number(body)
  return Number.isFinite(value) ? value : null
}

function collectNumericAmounts(text: string): AmountCandidate[] {
  const candidates: AmountCandidate[] = []

  for (const match of text.matchAll(NUMERIC_AMOUNT_RE)) {
    const body = match[2]
    const suffix = match[3]
    const half = match[4]
    if (body === undefined) continue

    const matchStart = match.index ?? 0
    const matchEnd = matchStart + match[0].length
    // Percentages ("10% de propina") are rates, not currency amounts.
    if (suffix === undefined && text[matchEnd] === '%') continue
    // "gaste$50" is still a currency amount even without a space before the symbol.
    const attachedDollar = match[1] === undefined && matchStart > 0 && text[matchStart - 1] === '$'
    const start = attachedDollar ? matchStart - 1 : matchStart

    const base = parseNumericValue(body)
    if (base === null) continue
    const multiplier = suffix === undefined ? 1 : (MAGNITUDES[suffix] ?? 1)
    const effectiveBase = half !== undefined ? base + 0.5 : base
    const hasDollar = match[1] !== undefined || attachedDollar
    const ambiguous =
      !hasDollar &&
      suffix === undefined &&
      BARE_INTEGER_RE.test(body) &&
      Number.isInteger(base) &&
      base >= 1 &&
      base <= 999

    candidates.push({
      start,
      end: matchEnd,
      value: Math.round(effectiveBase * multiplier),
      ambiguous,
    })
  }

  return candidates
}

function parseTensOrUnit(words: NormalizedToken[], index: number): ParsedWords | null {
  const token = words[index]
  if (token === undefined) return null

  const tens = TENS[token.text]
  if (tens !== undefined) {
    let value = tens
    let next = index + 1
    if (words[next]?.text === 'y' || words[next]?.text === 'i') {
      const unit = ONES[words[next + 1]?.text ?? '']
      if (unit !== undefined && unit >= 1 && unit <= 9) {
        value += unit
        next += 2
      }
    }
    return { value, next }
  }

  const ones = ONES[token.text]
  if (ones !== undefined) return { value: ones, next: index + 1 }
  return null
}

function parseBelowThousand(words: NormalizedToken[], index: number): ParsedWords | null {
  const token = words[index]
  if (token === undefined) return null

  const hundred = HUNDREDS[token.text]
  if (hundred !== undefined) {
    const remainder = parseTensOrUnit(words, index + 1)
    if (remainder !== null && remainder.value < 100) {
      return { value: hundred + remainder.value, next: remainder.next }
    }
    return { value: hundred, next: index + 1 }
  }

  return parseTensOrUnit(words, index)
}

function isThousandSlangWord(word: string | undefined): boolean {
  return word === 'luca' || word === 'lucas' || word === 'luquita' || word === 'luquitas'
}

function isMillionWord(word: string | undefined): boolean {
  return word === 'millon' || word === 'millones' || word === 'palo' || word === 'palos'
}

function isHalfSuffix(words: NormalizedToken[], index: number): boolean {
  return (
    words[index]?.text === 'y' &&
    (words[index + 1]?.text === 'medio' || words[index + 1]?.text === 'media')
  )
}

function parseSpelledAmount(words: NormalizedToken[], startIndex: number): ParsedWords | null {
  const first = words[startIndex]
  if (first === undefined) return null

  if (first.text === 'medio' && isMillionWord(words[startIndex + 1]?.text)) {
    return { value: 500_000, next: startIndex + 2 }
  }
  if (first.text === 'media' && isThousandSlangWord(words[startIndex + 1]?.text)) {
    return { value: 500, next: startIndex + 2 }
  }

  let total = 0
  let current: number | null = null
  let index = startIndex
  let sawScale = false
  let sawStrongNumber = false

  while (index < words.length) {
    const word = words[index]?.text

    if (word === 'mil' && isMillionWord(words[index + 1]?.text)) {
      total += (current ?? 1) * 1_000_000_000
      current = null
      sawScale = true
      index += 2
      continue
    }

    if (word === 'mil' || isThousandSlangWord(word)) {
      // Plural "lucas"/"luquitas" without a leading number is generic slang
      // ("mis lucas"), not 1.000 COP.
      if (current === null && (word === 'lucas' || word === 'luquitas')) break
      total += (current ?? 1) * 1_000
      current = null
      sawScale = true
      index += 1
      if (isHalfSuffix(words, index)) {
        total += 500
        index += 2
      }
      continue
    }

    if (isMillionWord(word)) {
      total += (current ?? 1) * 1_000_000
      current = null
      sawScale = true
      index += 1
      if (isHalfSuffix(words, index)) {
        total += 500_000
        index += 2
      }
      continue
    }

    const parsed = parseBelowThousand(words, index)
    if (parsed === null || current !== null) break

    current = parsed.value
    const lastWord = words[parsed.next - 1]?.text
    if (!(parsed.value === 1 && (lastWord === 'un' || lastWord === 'una'))) {
      sawStrongNumber = true
    }
    index = parsed.next
  }

  if (index === startIndex) return null
  // "un"/"una" alone is usually the article; it only counts when a scale follows.
  if (!sawScale && !sawStrongNumber) return null

  // Spoken Spanish omits "mil" after millions: "un millon doscientos" -> 1.200.000.
  let remainder = current ?? 0
  if (total >= 1_000_000 && total % 1_000_000 === 0 && remainder >= 100 && remainder <= 999) {
    remainder *= 1_000
  }

  return { value: total + remainder, next: index }
}

function collectSpelledAmounts(text: string): AmountCandidate[] {
  const tokens = tokenizeNormalized(text)
  const candidates: AmountCandidate[] = []

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === undefined || !WORD_ONLY_RE.test(token.text)) continue

    const parsed = parseSpelledAmount(tokens, index)
    if (parsed === null) continue

    // Spelled numbers above the supported maximum are not amounts, but their
    // tokens must still be consumed so no inner fragment is reported.
    index = parsed.next - 1
    if (parsed.value > MAX_SPELLED_AMOUNT) continue

    const lastToken = tokens[parsed.next - 1]
    if (lastToken === undefined) continue

    candidates.push({
      start: token.start,
      end: lastToken.end,
      value: parsed.value,
      ambiguous: false,
    })
  }

  return candidates
}

function prepareSpacedThousands(text: string): string {
  // "45 000" and "1 200 000" are common on mobile keyboards.
  return text.replace(/\b\d{1,3}(?: \d{3})+\b/g, (match) => match.replace(/ /g, '.'))
}

function prepareBillions(text: string): string {
  // "45 mil millones" is 45 * 1e9, not 45.000. Turning it into the numeric
  // equivalent lets the normal suffix multiplier handle the scale.
  return text
    .replace(/(\d+)\s+mil\s+millones\b/g, '$1.000 millones')
    .replace(/(\d+)\s+mil\s+millon\b/g, '$1.000 millon')
}

const TIP_PERCENT_AFTER_RE = /^\s*(?:mas|\+)\s+(\d{1,2}(?:[.,]\d+)?)%/
const SPLIT_DIVISOR_AFTER_RE = /^\s*(?:entre|dividido(?:\s+(?:entre|por))?)\s+(\d{1,2})(?![a-z0-9])/
const SPLIT_HALF_AFTER_RE = /^\s*(?:y\s+(?:me\s+toco\s+)?)?(?:la\s+mitad|mitad\s+y\s+mitad)\b/
const UNIT_MULTIPLY_BETWEEN_RE = /^(?:\s*x\s*|\s+[a-z]+(?:\s+[a-z]+)?\s+(?:de|a)\s+)$/
const UNIT_EACH_AFTER_RE = /^\s+cada\s+un[oa]\b/
const NON_QUANTITY_BEFORE_RE =
  /\b(?:calle|carrera|cra|kr|cll|av|avenida|transversal|diagonal|numero|no|el|del|al|hace|en)\s*$/

/**
 * Evaluates simple spoken financial arithmetic on already-extracted amounts:
 * - Unit multiplication ("2 cafes de 6 mil", "3 cervezas a 5 mil cada una")
 * - Bill splitting / vaca ("120 mil entre 4", "120 mil y me toco la mitad")
 * - Percentage additions ("50 mil mas 10% de propina")
 */
function applyArithmetic(text: string, amounts: AmountEntity[]): AmountEntity[] {
  if (amounts.length === 0) return amounts

  const result: AmountEntity[] = amounts.map((item) => ({ ...item }))
  const dropped = new Set<number>()

  for (let index = 0; index < result.length; index += 1) {
    if (dropped.has(index)) continue
    const current = result[index]!

    // 1. Unit multiplication: <qty 2..99> <1-2 words> (de|a) <unambiguous amount>
    if (
      index > 0 &&
      !current.ambiguous &&
      !dropped.has(index - 1) &&
      result[index - 1]!.ambiguous &&
      result[index - 1]!.value >= 2 &&
      result[index - 1]!.value <= 99
    ) {
      const qty = result[index - 1]!
      const beforeQty = text.slice(0, qty.start)
      const between = text.slice(qty.end, current.start)
      if (!NON_QUANTITY_BEFORE_RE.test(beforeQty) && UNIT_MULTIPLY_BETWEEN_RE.test(between)) {
        current.value = qty.value * current.value
        const eachMatch = UNIT_EACH_AFTER_RE.exec(text.slice(current.end))
        if (eachMatch !== null) {
          current.end += eachMatch[0].length
          current.raw = text.slice(current.start, current.end)
        }
        dropped.add(index - 1)
      }
    }

    // 2. Tip / percentage addition: <amount> mas 10%
    if (!current.ambiguous) {
      const tipMatch = TIP_PERCENT_AFTER_RE.exec(text.slice(current.end))
      if (tipMatch !== null) {
        const pct = Number(tipMatch[1]!.replace(',', '.'))
        if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
          current.value = Math.round(current.value * (1 + pct / 100))
          current.end += tipMatch[0].length
          current.raw = text.slice(current.start, current.end)
        }
      }
    }

    // 3. Bill splitting (vaca): <amount> entre N / la mitad
    if (!current.ambiguous) {
      const splitMatch = SPLIT_DIVISOR_AFTER_RE.exec(text.slice(current.end))
      if (splitMatch !== null) {
        const divisor = Number(splitMatch[1])
        if (Number.isInteger(divisor) && divisor >= 2 && divisor <= 50) {
          current.value = Math.round(current.value / divisor)
          current.end += splitMatch[0].length
          current.raw = text.slice(current.start, current.end)
          for (let next = index + 1; next < result.length; next += 1) {
            if (result[next]!.start < current.end) dropped.add(next)
          }
        }
      } else {
        const halfMatch = SPLIT_HALF_AFTER_RE.exec(text.slice(current.end))
        if (halfMatch !== null) {
          current.value = Math.round(current.value / 2)
          current.end += halfMatch[0].length
          current.raw = text.slice(current.start, current.end)
        }
      }
    }
  }

  return result.filter((_, index) => !dropped.has(index))
}

const NON_MONEY_COUNT_AFTER_RE =
  /^\s*(?:dias?|semanas?|quincenas?|mes(?:es)?|anos?|horas?|minutos?|cuotas?|tarjetas?|cuentas?|bolsillos?|opciones?|veces|vez|personas?|amigos?|hijos?|pagos?|deudas?|metas?)\b/
const EXPLICIT_MONEY_RAW_RE =
  /\$|\b(?:k|mil|luca|lucas|luquita|luquitas|millon|millones|palo|palos|m|mm)\b/

export function parseAmounts(text: string): AmountEntity[] {
  if (text === '') return []

  const prepared = prepareBillions(prepareSpacedThousands(text))
  const candidates = [...collectNumericAmounts(prepared), ...collectSpelledAmounts(prepared)]
  candidates.sort((a, b) => a.start - b.start || b.end - a.end)

  const amounts: AmountEntity[] = []
  let consumedUntil = 0

  for (const candidate of candidates) {
    if (candidate.start < consumedUntil) continue

    amounts.push({
      start: candidate.start,
      end: candidate.end,
      value: candidate.value,
      raw: prepared.slice(candidate.start, candidate.end),
      ambiguous: candidate.ambiguous,
    })
    consumedUntil = candidate.end
  }

  return applyArithmetic(prepared, amounts).filter((item) => {
    if (item.value >= 100 || EXPLICIT_MONEY_RAW_RE.test(item.raw)) return true
    return !NON_MONEY_COUNT_AFTER_RE.test(prepared.slice(item.end))
  })
}
