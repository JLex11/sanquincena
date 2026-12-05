import type { TextSpan } from './types'

// TypeScript's scanner (used by the test helpers through createScanner) hangs
// on regex literals containing '#'. Build this one from a string instead.
// biome-ignore lint/complexity/useRegexLiterals: '#' in a literal hangs the scanner.
const REFERENCE_RE = new RegExp(
  '\\b(ref|referencia|aprobacion|autorizacion|comprobante|nro|numero)\\b[\\s:#]*([a-z0-9-]{4,})',
  'g',
)

export interface ReferenceExtraction {
  reference?: string
  masks: TextSpan[]
}

export function extractReference(text: string): ReferenceExtraction {
  for (const match of text.matchAll(REFERENCE_RE)) {
    const value = match[2]
    if (value === undefined || !/\d/.test(value)) continue
    return {
      reference: value.toUpperCase(),
      masks: [{ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }],
    }
  }
  return { masks: [] }
}
