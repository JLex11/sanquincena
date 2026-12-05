import type { TextSpan } from './types'

export function overlaps(left: TextSpan, right: TextSpan): boolean {
  return left.start < right.end && right.start < left.end
}

export function isMasked(span: TextSpan, masks: readonly TextSpan[]): boolean {
  return masks.some((mask) => overlaps(span, mask))
}

/** Replaces every masked character with a space while preserving offsets. */
export function maskSpans(text: string, spans: readonly TextSpan[]): string {
  if (spans.length === 0) return text
  const chars = text.split('')
  for (const span of spans) {
    const start = Math.max(0, span.start)
    const end = Math.min(chars.length, span.end)
    for (let index = start; index < end; index += 1) {
      if (chars[index] !== '\n') chars[index] = ' '
    }
  }
  return chars.join('')
}

export function sliceSpan(text: string, span: TextSpan): string {
  return text.slice(span.start, span.end)
}

/** Span of a capture group inside the full match, in the source string. */
export function spanForMatch(match: RegExpExecArray, value: string): TextSpan {
  const base = match.index ?? 0
  const offset = match[0].indexOf(value)
  const start = base + Math.max(offset, 0)
  return { start, end: start + value.length }
}
