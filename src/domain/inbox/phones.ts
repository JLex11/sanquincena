import type { TextSpan } from './types'

// Bank messages append contact numbers after "dudas", "llamanos", "encuentranos".
// Every pattern below is deliberately narrow: a 9+ digit run is never a COP amount
// in this corpus (amounts use separators), but it is a phone or an account.
const PHONE_PATTERNS: readonly RegExp[] = [
  /\b0?1?800\d{6,}\b/g,
  /\b60\d{8}\b/g,
  /\b3\d{9}\b/g,
  /\b\d{9,}\b/g,
]

export function findPhoneMasks(text: string): TextSpan[] {
  const spans: TextSpan[] = []
  for (const pattern of PHONE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0
      spans.push({ start, end: start + match[0].length })
    }
  }
  return spans
}
