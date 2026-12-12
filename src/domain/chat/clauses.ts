import type { Pocket } from '../types'
import { normalizeText } from './normalize'
import { parseChatMessage } from './parse'
import type { ParseResult } from './types'

const HAS_DELIMITER_RE =
  /[,;\n]|\b(?:y|luego|despues|después|ademas|además|tambien|también|pero)\b/i

const STRONG_SEP_RE =
  /(?:\r?\n+|;+|(?<!\d),(?!\d)|,\s+|\s+(?:y\s+)?\b(?:luego|despues|después|ademas(?:\s+de\s+(?:eso|esto))?|además(?:\s+de\s+(?:eso|esto))?|tambien|también)\b\s+)/i

const SPELLED_TENS_BEFORE_Y_RE =
  /\b(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s*$/i
const SPELLED_ONES_AFTER_Y_RE = /^\s*(?:uno|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/i
const HALF_AFTER_Y_RE = /^\s*(?:medi[oa]|me\s+toco\s+la\s+mitad|mitad)\b/i
const DAY_PAIR_BEFORE_Y_RE = /\bel\s+\d{1,2}\s*$/i
const DAY_PAIR_AFTER_Y_RE = /^\s*\d{1,2}\s+de\b/i

// Pure conversational filler ("ah", "oye", "bueno", "emm") must not veto an
// otherwise valid split, and a trailing "en total ..." clause repeats amounts
// that were already counted.
const NOISE_CLAUSE_TOKENS: ReadonlySet<string> = new Set([
  'ah',
  'oye',
  'bueno',
  'emm',
  'eh',
  'um',
  'uh',
  'mmm',
  'ey',
  'uy',
])
const SUMMARY_CLAUSE_RE = /^(?:en\s+)?total\b/

function normalizedClause(clause: string): string {
  return normalizeText(clause).text
}

function isNoiseClause(clause: string): boolean {
  const tokens = normalizedClause(clause).split(/\s+/).filter(Boolean)
  return tokens.length > 0 && tokens.every((token) => NOISE_CLAUSE_TOKENS.has(token))
}

// A clause that starts with "total" is only a summary when it carries no
// movement of its own: "en total 80k" repeats earlier amounts, but
// "total gasté 50 mil en almuerzo" is a real expense that must split normally.
const MOVEMENT_VERB_RE =
  /\b(?:gaste|gasto|pague|pago|compre|compro|recibi|recibo|cobre|cobro|vendi|vendo|gane|gano|merque|tanquee|recargue|ingrese|ingreso|saque|saco|abone|abono|salio|entro|debo|debe|deben|preste|presto|pase|pasa|transferi|ahorre|ahorra|me\s+(?:pagaron|consignaron|cobraron|devolvieron|transfirieron|pasaron|giraron|descontaron|debitaron|cayo|llego))\b/

function isSummaryClause(clause: string): boolean {
  const normalized = normalizedClause(clause)
  if (!SUMMARY_CLAUSE_RE.test(normalized)) return false
  return !MOVEMENT_VERB_RE.test(normalized)
}

function isDroppedClause(clause: string): boolean {
  return isNoiseClause(clause) || isSummaryClause(clause)
}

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

function hasEnoughDistinctOperations(parsedClauses: readonly ParseResult[]): boolean {
  const amountClauses = parsedClauses.filter((p) => p.entities.amounts.length > 0).length
  const distinctIntents = new Set(parsedClauses.map((p) => p.intent)).size
  return amountClauses >= 2 || distinctIntents >= 2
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

  // "me consignaron 2.5 millones" / "me devolvieron 10000" are complete
  // operations even without an explicit concept next to the amount.
  return (hasAmount && hasConcept) || (hasKind && hasConcept) || (hasKind && hasAmount)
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
  // Fast path: without any delimiter there is nothing to split. Parses made
  // while probing "pero"/"y" expansions are cached and reused below, so each
  // distinct clause text is parsed at most once per call.
  if (!HAS_DELIMITER_RE.test(input)) return null

  const parseCache = new Map<string, ParseResult>()
  const parseClause = (clause: string): ParseResult => {
    // Callers may annotate the result (query, handoff removal). Hand out a
    // shallow clone per clause so identical clauses never share — and never
    // mutate — the cached ParseResult.
    const cached = parseCache.get(clause)
    if (cached !== undefined) return { ...cached }
    const parsed = parseChatMessage(clause, {
      todayISO,
      ...(pockets !== undefined ? { pockets } : {}),
    })
    parseCache.set(clause, parsed)
    return { ...parsed }
  }

  // "pero" is a weak separator: split on it only when every side is itself an
  // independent operation ("... pero no estoy seguro" stays one clause).
  const expandPero = (segment: string): string[] => {
    const parts = segment
      .split(/\s+pero\s+/i)
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
    if (parts.length < 2) return [segment]
    const kept = parts.filter((part) => !isDroppedClause(part))
    if (kept.length < 2) return [segment]
    const parsed = kept.map(parseClause)
    return parsed.every(isIndependentClause) ? kept : [segment]
  }

  const expandY = (segment: string): string[] => {
    const parts = splitOnConjunctionY(segment)
    if (parts.length < 2) return [segment]
    const kept = parts.filter((part) => !isDroppedClause(part))
    if (kept.length === 1) return kept
    if (kept.length < 2) return [segment]
    const parsed = kept.map(parseClause)
    if (!parsed.every(isIndependentClause)) return [segment]
    return hasEnoughDistinctOperations(parsed) ? kept : [segment]
  }

  const strongParts = input
    .split(STRONG_SEP_RE)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !isDroppedClause(part))
  if (strongParts.length === 0) return null

  const rawClauses: string[] = []
  for (const part of strongParts) {
    for (const peroPart of expandPero(part)) {
      rawClauses.push(...expandY(peroPart))
    }
  }
  if (rawClauses.length < 2) return null

  const parsedClauses = rawClauses.map(parseClause)
  if (!parsedClauses.every(isIndependentClause)) return null

  // Require at least two distinct amounts OR two distinct intents/verbs so a
  // single movement with a compound title never splits accidentally.
  if (!hasEnoughDistinctOperations(parsedClauses)) return null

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
