import type { TextSpan } from './types'

const COMBINING_MARKS = /[\u0300-\u036f]/g
const SPACE = /^\s+$/
const TOKEN_RE = /[a-z0-9$]+(?:[.,][0-9]+)*/g
const NORMALIZED_PHRASE_RE = /^[a-z0-9$.,% ]+$/

export interface NormalizedText {
  /** Lowercase, accent-free, single-spaced text. */
  text: string
  /** Maps every normalized char index to its starting index in the original text. */
  indexMap: number[]
}

export interface NormalizedToken {
  text: string
  start: number
  end: number
}

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(COMBINING_MARKS, '')
}

function isKeptCode(code: number): boolean {
  return (
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 36 ||
    code === 46 ||
    code === 44 ||
    code === 37
  )
}

function isAsciiWhitespace(code: number): boolean {
  return code === 32 || (code >= 9 && code <= 13)
}

/**
 * Normalizes Spanish input without throwing away the link to the original text,
 * so the UI can highlight exactly what the parser understood.
 */
export function normalizeText(input: string): NormalizedText {
  const out: string[] = []
  const indexMap: number[] = []
  let lastWasSpace = false
  let originalIndex = 0

  for (const char of input) {
    const charStart = originalIndex
    originalIndex += char.length
    const code = char.charCodeAt(0)

    // Most input is ASCII: skip the NFD pass entirely on that fast path.
    const folded = code < 128 ? char.toLowerCase() : stripAccents(char).toLowerCase()
    if (folded === '') continue

    if (code < 128 ? isAsciiWhitespace(code) : SPACE.test(folded)) {
      if (out.length > 0 && !lastWasSpace) {
        out.push(' ')
        indexMap.push(charStart)
        lastWasSpace = true
      }
      continue
    }

    for (const part of folded) {
      const partCode = part.charCodeAt(0)
      if (!isKeptCode(partCode)) continue
      if (partCode === 46 || partCode === 44) {
        const previous = out.length > 0 ? out[out.length - 1]!.charCodeAt(0) : -1
        const next = originalIndex < input.length ? input.charCodeAt(originalIndex) : -1
        // Separators are only meaningful between digits; otherwise they are
        // sentence punctuation and would break amount parsing.
        if (previous < 48 || previous > 57 || next < 48 || next > 57) continue
      }
      out.push(part)
      indexMap.push(charStart)
      lastWasSpace = false
    }
  }

  while (out.length > 0 && out[out.length - 1] === ' ') {
    out.pop()
    indexMap.pop()
  }

  return { text: out.join(''), indexMap }
}

export function tokenizeNormalized(text: string): NormalizedToken[] {
  const tokens: NormalizedToken[] = []
  for (const match of text.matchAll(TOKEN_RE)) {
    const value = match[0]
    const start = match.index ?? 0
    tokens.push({ text: value, start, end: start + value.length })
  }
  return tokens
}

/** Converts a span in normalized coordinates back to the original input. */
export function toOriginalSpan(normalized: NormalizedText, span: TextSpan): TextSpan {
  if (span.end <= span.start) {
    const index = normalized.indexMap[span.start] ?? normalized.indexMap.length
    return { start: index, end: index }
  }
  const start = normalized.indexMap[span.start] ?? 0
  const last = normalized.indexMap[span.end - 1] ?? start
  return { start, end: last + 1 }
}

/** Trims a normalized span so callers can slice without carrying whitespace. */
export function sliceNormalized(text: string, span: TextSpan): string {
  return text.slice(span.start, span.end).trim()
}

export function hasWordAt(text: string, word: string, index: number): boolean {
  const end = index + word.length
  if (text.slice(index, end) !== word) return false
  const before = index === 0 ? ' ' : text[index - 1]
  const after = end >= text.length ? ' ' : text[end]
  return !/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)
}

/**
 * Affirmative "sí" vs conditional "si". Normalization strips the accent and
 * the comma, so the raw text carries the evidence: an accented "sí" is
 * always affirmative, and a leading unaccented "si" followed by a past-tense
 * recording verb ("si gasté 20 mil…") reads as that same affirmation once
 * the input is normalized. Either reading is vetoed by a question mark or a
 * hypothetical consequence ("¿cuánto me queda libre?"), which keeps a real
 * conditional ("si gasto 200 mil… cuánto me queda") a what-if.
 */
const AFFIRMATIVE_PAST_RE =
  /\bsi\s+(?:me\s+)?(?:gaste|pague|compre|recibi|ingrese|cobre|vendi|gane|saque|abone|merque|tanquee|recargue|solte|mecatie|corone|pagaron|consignaron|cobraron|pasaron|llego)\b/
const HYPOTHETICAL_CONSEQUENCE_RE =
  /\b(?:cuanto|cuanta|cuantos|cuantas|me\s+alcanza|me\s+queda|podre|podras|podria|voy\s+a\s+poder|que\s+pasa\s+si|en\s+caso\s+de|como\s+quedo|como\s+quedaria)\b/

export function isAffirmativeSi(rawInput: string, normalizedText?: string): boolean {
  const normalized = (normalizedText ?? normalizeText(rawInput).text).trim()
  const leadingSi =
    /^(?:y\s+)?si\b/.test(normalized) ||
    /^(?:oye|hola|bueno|ah)\s+(?:y\s+)?si\b/.test(normalized)
  if (!leadingSi) return false
  if (/[?¿]/.test(rawInput)) return false
  if (HYPOTHETICAL_CONSEQUENCE_RE.test(normalized)) return false
  const decomposed = rawInput.normalize('NFD')
  if (/\bsi\u0301/.test(decomposed) || /\bsí\b/i.test(rawInput)) return true
  return AFFIRMATIVE_PAST_RE.test(normalized)
}

/** Fast path for phrases that are already lowercase and accent-free. */
export function normalizePhrase(phrase: string): string {
  if (NORMALIZED_PHRASE_RE.test(phrase)) return phrase.trim()
  return stripAccents(phrase).toLowerCase().trim()
}
