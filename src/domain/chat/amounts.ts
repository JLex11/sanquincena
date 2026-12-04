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
  m: 1_000_000,
  millon: 1_000_000,
  millones: 1_000_000,
  mm: 1_000_000_000,
}

const WORD_ONLY_RE = /^[a-z]+$/
const BARE_INTEGER_RE = /^\d+$/
const NUMERIC_AMOUNT_RE =
  /(?<![a-z0-9])(\$ ?)?(\d+(?:[.,]\d+)*)(?: ?(millones|millon|mil|mm|m|k))?(?![a-z0-9])/g

function parseNumericValue(body: string): number | null {
  const commaIndex = body.indexOf(',')
  const integerPart = commaIndex === -1 ? body : body.slice(0, commaIndex)
  const fraction = commaIndex === -1 ? '' : body.slice(commaIndex + 1).replace(/[.,]/g, '')

  let integerValue: number

  if (integerPart.includes('.')) {
    const groups = integerPart.split('.')
    const thousands =
      groups.length > 1 &&
      groups[0] !== undefined &&
      groups[0].length <= 3 &&
      groups.slice(1).every((group) => /^\d{3}$/.test(group))

    if (thousands) {
      integerValue = Number(groups.join(''))
    } else if (groups.length === 2) {
      integerValue = Number(`${groups[0]}.${groups[1]}`)
    } else {
      // Malformed groups such as 1.2.3 are not a COP amount.
      return null
    }
  } else {
    integerValue = Number(integerPart)
    if (!Number.isFinite(integerValue)) return null
  }

  if (fraction === '') return integerValue
  return Number(`${Math.trunc(integerValue)}.${fraction}`)
}

function collectNumericAmounts(text: string): AmountCandidate[] {
  const candidates: AmountCandidate[] = []

  for (const match of text.matchAll(NUMERIC_AMOUNT_RE)) {
    const body = match[2]
    const suffix = match[3]
    if (body === undefined) continue

    const matchStart = match.index ?? 0
    const matchEnd = matchStart + match[0].length
    // "gaste$50" is still a currency amount even without a space before the symbol.
    const attachedDollar = match[1] === undefined && matchStart > 0 && text[matchStart - 1] === '$'
    const start = attachedDollar ? matchStart - 1 : matchStart

    const base = parseNumericValue(body)
    if (base === null) continue
    const multiplier = suffix === undefined ? 1 : (MAGNITUDES[suffix] ?? 1)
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
      value: Math.round(base * multiplier),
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

function isMillionWord(word: string | undefined): boolean {
  return word === 'millon' || word === 'millones'
}

function parseSpelledAmount(words: NormalizedToken[], startIndex: number): ParsedWords | null {
  const first = words[startIndex]
  if (first === undefined) return null

  if (first.text === 'medio' && isMillionWord(words[startIndex + 1]?.text)) {
    return { value: 500_000, next: startIndex + 2 }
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

    if (word === 'mil') {
      total += (current ?? 1) * 1_000
      current = null
      sawScale = true
      index += 1
      continue
    }

    if (isMillionWord(word)) {
      total += (current ?? 1) * 1_000_000
      current = null
      sawScale = true
      index += 1
      continue
    }

    const parsed = parseBelowThousand(words, index)
    if (parsed === null || current !== null) break

    current = parsed.value
    const lastWord = words[parsed.next - 1]?.text
    if (!(parsed.value === 1 && lastWord === 'un')) sawStrongNumber = true
    index = parsed.next
  }

  if (index === startIndex) return null
  // "un" alone is usually the article; it only counts when a scale follows.
  if (!sawScale && !sawStrongNumber) return null

  return { value: total + (current ?? 0), next: index }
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

  return amounts
}
