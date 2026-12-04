import type { TextSpan } from './types'

const COMBINING_MARKS = /[\u0300-\u036f]/g
const KEPT_CHAR = /^[a-z0-9$.,%]$/
const SPACE = /^\s+$/
const TOKEN_RE = /[a-z0-9$]+(?:[.,][0-9]+)*/g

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

    const folded = stripAccents(char).toLowerCase()
    if (folded === '') continue

    if (SPACE.test(folded)) {
      if (out.length > 0 && !lastWasSpace) {
        out.push(' ')
        indexMap.push(charStart)
        lastWasSpace = true
      }
      continue
    }

    for (const part of folded) {
      if (!KEPT_CHAR.test(part)) continue
      if (part === '.' || part === ',') {
        const previous = out[out.length - 1] ?? ''
        const next = input[originalIndex] ?? ''
        // Separators are only meaningful between digits; otherwise they are
        // sentence punctuation and would break amount parsing.
        if (!/[0-9]/.test(previous) || !/[0-9]/.test(next)) continue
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
