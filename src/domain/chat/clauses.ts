import type { Pocket } from '../types'
import { normalizeText } from './normalize'
import { parseChatMessage } from './parse'
import type { ParseResult } from './types'

const HAS_DELIMITER_RE = /[,;\n]|\b(?:y|luego|despues|después|ademas|además|tambien|también)\b/i

const STRONG_SEP_RE =
  /(?:\r?\n+|;+|(?<!\d),(?!\d)|,\s+|\s+(?:y\s+)?\b(?:luego|despues|después|ademas(?:\s+de\s+(?:eso|esto))?|además(?:\s+de\s+(?:eso|esto))?|tambien|también)\b\s+)/i

const SPELLED_TENS_BEFORE_Y_RE =
  /\b(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s*$/i
const SPELLED_ONES_AFTER_Y_RE = /^\s*(?:uno|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/i
const HALF_AFTER_Y_RE = /^\s*(?:medi[oa]|me\s+toco\s+la\s+mitad|mitad)\b/i
const DAY_PAIR_BEFORE_Y_RE = /\bel\s+\d{1,2}\s*$/i
const DAY_PAIR_AFTER_Y_RE = /^\s*\d{1,2}\s+de\b/i

function splitOnConjunctionY(segment: string): string[] {
  const parts: string[] = []
  const regex = /\s+y\s+/gi
  let lastIndex = 0
  let match = regex.exec(segment)

  while (match !== null) {
    const before = segment.slice(lastIndex, match.index)
    const after = segment.slice(match.index + match[0].length)
    const isNumberJoin =
      SPELLED_TENS_BEFORE_Y_RE.test(before) && SPELLED_ONES_AFTER_Y_RE.test(after)
    const isHalfJoin = HALF_AFTER_Y_RE.test(after)
    const isDayPair = DAY_PAIR_BEFORE_Y_RE.test(before) && DAY_PAIR_AFTER_Y_RE.test(after)

    if (!isNumberJoin && !isHalfJoin && !isDayPair) {
      parts.push(before.trim())
      lastIndex = match.index + match[0].length
    }
    match = regex.exec(segment)
  }

  parts.push(segment.slice(lastIndex).trim())
  return parts.filter((part) => part.length > 0)
}

function splitRawClauses(input: string): string[] {
  const strongParts = input
    .split(STRONG_SEP_RE)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)

  const clauses: string[] = []
  for (const part of strongParts) {
    clauses.push(...splitOnConjunctionY(part))
  }
  return clauses
}

function isIndependentClause(parsed: ParseResult): boolean {
  if (parsed.intent === 'unknown') return false
  if (parsed.intent.startsWith('query_')) return true
  if (
    parsed.intent === 'create_debt' ||
    parsed.intent === 'create_receivable' ||
    parsed.intent === 'transfer_pockets'
  ) {
    return true
  }

  const hasConcept =
    parsed.entities.contentTokens.length > 0 || parsed.entities.categories.length > 0
  const hasAmount = parsed.entities.amounts.length > 0
  const hasKind = parsed.entities.kind !== undefined

  return (hasAmount && hasConcept) || (hasKind && hasConcept)
}

function leadingKindVerb(parsed: ParseResult): string | undefined {
  if (parsed.intent !== 'create_movement') return undefined
  const kind = parsed.entities.kind
  if (kind === undefined) return undefined
  return parsed.normalized.slice(kind.start, kind.end).trim() || undefined
}

/**
 * Splits a message that chains 2+ independent operations (e.g.
 * "gaste 20 mil en almuerzo y 15 mil en uber", "me pagaron la quincena de 2M
 * y pase 500 mil a ahorros", "pague el arriendo y dime cuanto me queda").
 *
 * Returns `null` for single-operation messages so callers keep the fast path.
 */
export interface ChainedClauseSplit {
  /** Final clause texts, after any inherited-verb rewrite. */
  clauses: string[]
  /** Clause texts before the inherited-verb rewrite. */
  rawClauses: string[]
  /** Parse of each raw clause, aligned with rawClauses. */
  parsedClauses: ParseResult[]
}

/**
 * Like splitChainedClauses, but also returns the per-clause parses so callers
 * that interpret every clause can reuse them instead of parsing twice. A
 * clause whose final text differs from its raw text (inherited verb) still
 * needs its own parse.
 */
export function splitChainedClausesDetailed(
  input: string,
  todayISO: string,
  pockets?: readonly Pocket[],
): ChainedClauseSplit | null {
  if (!HAS_DELIMITER_RE.test(input)) return null

  const rawClauses = splitRawClauses(input)
  if (rawClauses.length < 2) return null

  const parsedClauses = rawClauses.map((clause) =>
    parseChatMessage(clause, {
      todayISO,
      ...(pockets !== undefined ? { pockets } : {}),
    }),
  )
  if (!parsedClauses.every(isIndependentClause)) return null

  // Require at least two distinct amounts OR two distinct intents/verbs so a
  // single movement with a compound title never splits accidentally.
  const amountClauses = parsedClauses.filter((p) => p.entities.amounts.length > 0).length
  const distinctIntents = new Set(parsedClauses.map((p) => p.intent)).size
  if (amountClauses < 2 && distinctIntents < 2) return null

  // Inherit the leading movement verb for subsequent bare items in a list
  // ("gaste 20 mil en almuerzo y 15 mil en uber" -> "gaste 15 mil en uber").
  const inheritedVerb = leadingKindVerb(parsedClauses[0]!)
  const clauses = rawClauses.map((clause, index) => {
    if (index === 0 || inheritedVerb === undefined) return clause
    const parsed = parsedClauses[index]!
    if (
      parsed.intent === 'create_movement' &&
      parsed.entities.kind === undefined &&
      parsed.entities.amounts.length > 0
    ) {
      // Avoid duplicating if the raw text already starts with the verb.
      const normalizedClause = normalizeText(clause).text
      if (!normalizedClause.startsWith(inheritedVerb)) {
        return `${inheritedVerb} ${clause}`
      }
    }
    return clause
  })
  return { clauses, rawClauses, parsedClauses }
}

export function splitChainedClauses(input: string, todayISO: string): string[] | null {
  return splitChainedClausesDetailed(input, todayISO)?.clauses ?? null
}
