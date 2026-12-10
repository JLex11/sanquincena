import { parseAmounts } from '../amounts'
import { hasAnyPhrase } from '../lexicon'
import { normalizeText, tokenizeNormalized } from '../normalize'
import { segmentGluedText } from '../segment'
import type { QuerySpec } from './types'

export type QueryReference =
  | { kind: 'recall'; query: QuerySpec }
  | { kind: 'events'; query: QuerySpec }
  | { kind: 'compare_previous'; current: QuerySpec; previous: QuerySpec }

/** Kinds whose answers describe money moving during a period. */
const MOVEMENT_STYLE_KINDS: ReadonlySet<QuerySpec['kind']> = new Set<QuerySpec['kind']>([
  'movements',
  'breakdown',
  'trend',
  'events',
  'upcoming',
])

// Mirrors followUp.ts: a reference must never swallow a registration. Keep
// the list small and explicit instead of importing it, so the two guards can
// evolve independently.
const REGISTRATION_VERBS: ReadonlySet<string> = new Set<string>([
  'gaste',
  'gastar',
  'pague',
  'pagar',
  'compre',
  'comprar',
  'recibi',
  'recibir',
  'ingrese',
  'ingresar',
  'cobre',
  'cobrar',
  'anota',
  'anotar',
  'registra',
  'registrar',
  'agrega',
  'agregar',
  'crea',
  'crear',
  'vendi',
  'gane',
  'saque',
  'abone',
])

const REGISTRATION_PHRASES = ['me llego', 'me pagaron'] as const

const RECALL_PHRASES: ReadonlySet<string> = new Set<string>([
  'vuelve a la anterior',
  'vuelve a la consulta anterior',
  'regresa a la anterior',
  'la anterior',
  'lo anterior',
  'muestrame la anterior',
])

const EVENTS_PHRASES: ReadonlySet<string> = new Set<string>([
  'eso',
  'muestrame eso',
  'ver eso',
  'detalle de eso',
  'los movimientos de eso',
])

const COMPARE_PHRASES: ReadonlySet<string> = new Set<string>([
  'compara con la anterior',
  'comparalo con la anterior',
  'comparalo con la consulta anterior',
  'comparado con la anterior',
  'frente a la anterior',
  'versus la anterior',
  'contra la anterior',
])

function normalizeReference(text: string): string {
  return segmentGluedText(normalizeText(text).text)
}

/** Segmentation splits "compáralo" into "compara lo"; rejoin it for matching. */
function canonicalize(text: string): string {
  return text.replace(/(^|\s)compara lo(?=\s|$)/g, '$1comparalo')
}

function stripPoliteness(text: string): string {
  let result = text.trim()
  result = result.replace(/^por favor\s+/, '')
  result = result.replace(/^(?:y|e)\s+/, '')
  result = result.replace(/\s+por favor$/, '')
  return result.replace(/\s+/g, ' ').trim()
}

function hasRegistrationVerb(text: string): boolean {
  for (const token of tokenizeNormalized(text)) {
    if (REGISTRATION_VERBS.has(token.text)) return true
  }
  return hasAnyPhrase(text, REGISTRATION_PHRASES)
}

function isMovementStyle(spec: QuerySpec): boolean {
  return MOVEMENT_STYLE_KINDS.has(spec.kind)
}

/**
 * Reads a short phrase that points back to an earlier query. The history is
 * ordered most recent first. Only exact reference phrases match: a period
 * comparison such as «compáralo con el mes anterior» belongs to followUp.
 */
export interface ResolveQueryReferenceOptions {
  /** The text already went through normalizeText + segmentGluedText. */
  alreadyNormalized?: boolean
}

export function resolveQueryReference(
  text: string,
  history: readonly QuerySpec[],
  _todayISO: string,
  options?: ResolveQueryReferenceOptions,
): QueryReference | null {
  const normalized = options?.alreadyNormalized ? text : normalizeReference(text)
  if (normalized === '') return null
  if (parseAmounts(normalized).length > 0) return null
  if (hasRegistrationVerb(normalized)) return null

  const phrase = stripPoliteness(canonicalize(normalized))
  if (phrase === '') return null

  if (RECALL_PHRASES.has(phrase)) {
    const previous = history[1]
    return previous ? { kind: 'recall', query: previous } : null
  }

  if (EVENTS_PHRASES.has(phrase)) {
    const last = history[0]
    if (!last || !isMovementStyle(last)) return null
    return { kind: 'events', query: { ...last, kind: 'events', compare: undefined } }
  }

  if (COMPARE_PHRASES.has(phrase)) {
    const current = history[0]
    const previous = history[1]
    if (!current || !previous) return null
    if (!isMovementStyle(current) || !isMovementStyle(previous)) return null
    return { kind: 'compare_previous', current, previous }
  }

  return null
}
