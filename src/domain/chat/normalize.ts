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

/** Fast path for phrases that are already lowercase and accent-free. */
export function normalizePhrase(phrase: string): string {
  if (NORMALIZED_PHRASE_RE.test(phrase)) return phrase.trim()
  return stripAccents(phrase).toLowerCase().trim()
}
