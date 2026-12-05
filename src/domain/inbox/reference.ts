import type { TextSpan } from './types'

const REFERENCE_RE =
  /\b(ref|referencia|aprobacion|autorizacion|comprobante|nro|numero)\b[\s:\x23]*([a-z0-9-]{4,})/g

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
