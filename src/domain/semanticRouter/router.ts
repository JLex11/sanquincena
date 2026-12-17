import { buildDraftLabel, validateDraft } from '../chat/draft'
import { isNegatedMovement } from '../chat/intent'
import { type Interpretation, isConditionalStepText } from '../chat/interpret'
import { findPockets, scanCategoryEntities } from '../chat/lexicon'
import { normalizeText, tokenizeNormalized } from '../chat/normalize'
import { buildAnswer } from '../chat/query/engine'
import { parseQueryPeriod, withPayPeriods } from '../chat/query/period'
import type { QuerySpec, TriageSnapshot } from '../chat/query/types'
import { resolveCandidates } from '../chat/resolve'
import type { ChatIntent, DraftCandidate, ParseResult } from '../chat/types'
import { daysInTwelveMonthHorizon } from '../format'
import { projectCashFlow } from '../projection'
import type { Budget, FinancialState, ProjectionResult } from '../types'
import { CATEGORY_PROTOTYPES, QUERY_PROTOTYPES, type SemanticQueryKind } from './prototypes'

export type EmbedFn = (text: string) => Promise<number[] | null>

export interface SemanticIndex {
  queryPrototypes: Array<{ kind: SemanticQueryKind; vector: number[] }>
  categoryPrototypes: Array<{ category: string; vector: number[] }>
}

export interface SemanticQueryMatch {
  kind: SemanticQueryKind
  score: number
  margin: number
}

export interface SemanticCategoryMatch {
  category: string
  score: number
  margin: number
}

export interface SemanticClassifyOptions {
  minScore?: number
  minMargin?: number
}

export interface SemanticRouteOptions {
  rawText: string
  state: FinancialState
  todayISO: string
  projection?: ProjectionResult
  budgets?: readonly Budget[]
  triage?: TriageSnapshot
  payCycleDays?: readonly number[]
}

const TEMPORAL_NOISE_PATTERNS: readonly RegExp[] = [
  /\b(?:del|desde el|desde|entre el|entre)\s+\d{1,2}(?:\s+(?:de\s+)?[a-z]+)?\s*(?:al|a|hasta|y|–|-)\s*(?:el\s+)?\d{1,2}(?:\s+(?:de\s+)?[a-z]+)?\b/g,
  /\b(?:ultimos|ultimas|proximos|proximas)\s+\d{1,3}\s+(?:dias?|semanas?|meses?)\b/g,
  /\b(?:esta|la)\s+(?:semana|quincena)\s*(?:pasada|anterior|previa|antepasada|que viene)?\b/g,
  /\b(?:semana|quincena)\s+(?:pasada|anterior|previa|antepasada|que viene)\b/g,
  /\b(?:este|el)\s+(?:mes|ano)\s*(?:pasado|anterior|previo|antepasado|que viene)?\b/g,
  /\b(?:mes|ano)\s+(?:pasado|anterior|previo|antepasado|que viene)\b/g,
  /\b(?:el\s+)?fin\s+de\s+semana(?:\s+(?:pasado|anterior|previo))?\b/g,
  /\b(?:hoy|ayer|anteayer|antier|ultimamente|recientemente)\b/g,
]

/**
 * Strips temporal/period phrases before embedding for query-view routing so
 * words like "este mes" do not bias E5 toward projection/trend.
 * The deterministic period parser still runs on the full original text.
 */
export function stripTemporalPhrasesForRouting(text: string): string {
  const normalized = normalizeText(text).text
  let cleaned = normalized
  for (const pattern of TEMPORAL_NOISE_PATTERNS) {
    cleaned = cleaned.replace(pattern, ' ')
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim()
  return cleaned.length >= 4 ? cleaned : normalized
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    dot += x * y
    normA += x * x
    normB += y * y
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  if (!Number.isFinite(denom) || denom <= 1e-12) return 0
  return dot / denom
}

/**
 * Builds the in-memory prototype index once per loaded embedding model.
 * Returns null if embedding fails (e.g. model unavailable or unloaded).
 */
export async function buildSemanticIndex(embed: EmbedFn): Promise<SemanticIndex | null> {
  const queryPrototypes: SemanticIndex['queryPrototypes'] = []
  for (const proto of QUERY_PROTOTYPES) {
    // E5 multilingual models expect "passage: " on prototype/index texts and "query: " on queries.
    const vector = await embed(`passage: ${proto.text}`)
    if (!vector || vector.length === 0) return null
    queryPrototypes.push({ kind: proto.kind, vector })
  }
  const categoryPrototypes: SemanticIndex['categoryPrototypes'] = []
  for (const proto of CATEGORY_PROTOTYPES) {
    const vector = await embed(`passage: ${proto.text}`)
    if (!vector || vector.length === 0) return null
    categoryPrototypes.push({ category: proto.category, vector })
  }
  return { queryPrototypes, categoryPrototypes }
}

export function classifySemanticQuery(
  vector: readonly number[],
  index: SemanticIndex,
  options?: SemanticClassifyOptions,
): SemanticQueryMatch | null {
  const minScore = options?.minScore ?? 0.8
  const minMargin = options?.minMargin ?? 0.008
  const bestByKind = new Map<SemanticQueryKind, number>()
  for (const proto of index.queryPrototypes) {
    const score = cosineSimilarity(vector, proto.vector)
    const prev = bestByKind.get(proto.kind)
    if (prev === undefined || score > prev) bestByKind.set(proto.kind, score)
  }
  let topKind: SemanticQueryKind | null = null
  let topScore = -Infinity
  let secondScore = -Infinity
  for (const [kind, score] of bestByKind.entries()) {
    if (score > topScore) {
      secondScore = topScore
      topScore = score
      topKind = kind
    } else if (score > secondScore) {
      secondScore = score
    }
  }
  if (topKind === null || topScore < minScore) return null
  const margin = Number.isFinite(secondScore) ? topScore - secondScore : topScore
  if (margin < minMargin) return null
  return { kind: topKind, score: topScore, margin }
}

export function classifySemanticCategory(
  vector: readonly number[],
  index: SemanticIndex,
  options?: SemanticClassifyOptions,
): SemanticCategoryMatch | null {
  const minScore = options?.minScore ?? 0.78
  const minMargin = options?.minMargin ?? 0.008
  let topCategory: string | null = null
  let topScore = -Infinity
  let secondScore = -Infinity
  for (const proto of index.categoryPrototypes) {
    const score = cosineSimilarity(vector, proto.vector)
    if (score > topScore) {
      secondScore = topScore
      topScore = score
      topCategory = proto.category
    } else if (score > secondScore) {
      secondScore = score
    }
  }
  if (topCategory === null || topScore < minScore) return null
  const margin = Number.isFinite(secondScore) ? topScore - secondScore : topScore
  if (margin < minMargin) return null
  return { category: topCategory, score: topScore, margin }
}

export type SemanticNeed = 'query' | 'category' | null

/**
 * Decides whether a lexical interpretation benefits from offline semantic routing:
 * - `'query'`: the lexical parser found no executable answer, handoff, or amount-backed draft.
 * - `'category'`: the lexical parser built an amount-backed movement draft without a category.
 */
export function semanticNeedFor(interpretation: Interpretation): SemanticNeed {
  if (interpretation.settlement) return null
  if (interpretation.answer !== undefined || interpretation.parsed.handoff !== undefined) {
    return null
  }
  const { parsed, candidates } = interpretation
  if (
    parsed.intent === 'unknown' ||
    candidates.length === 0 ||
    (parsed.intent === 'create_movement' &&
      parsed.entities.amounts.length === 0 &&
      parsed.entities.kind === undefined &&
      parsed.entities.categories.length === 0)
  ) {
    return 'query'
  }
  if (
    parsed.intent === 'create_movement' &&
    parsed.entities.amounts.length > 0 &&
    candidates.some((c) => c.draft.category === undefined)
  ) {
    return 'category'
  }
  return null
}

function intentForQueryKind(kind: SemanticQueryKind): ChatIntent {
  switch (kind) {
    case 'balance':
    case 'safe_to_spend':
      return 'query_balance'
    case 'projection':
    case 'briefing':
      return 'query_projection'
    case 'debts':
      return 'query_debts'
    case 'receivables':
      return 'query_receivables'
    case 'upcoming':
      return 'query_upcoming'
    default:
      return 'query_movements'
  }
}

/**
 * Builds a deterministic QuerySpec from a semantically matched query kind while
 * keeping periods, pockets, categories and calculations 100% deterministic.
 */
export function applySemanticQueryRoute(
  baseInterpretation: Interpretation,
  match: SemanticQueryMatch,
  options: SemanticRouteOptions,
): Interpretation | null {
  const normalized = baseInterpretation.parsed.normalized || normalizeText(options.rawText).text
  if (isNegatedMovement(normalized) || isConditionalStepText(options.rawText)) return null

  const defaultDirection =
    match.kind === 'upcoming' || match.kind === 'projection' ? 'future' : 'current'
  const period =
    match.kind === 'balance' ||
    match.kind === 'safe_to_spend' ||
    match.kind === 'debts' ||
    match.kind === 'receivables'
      ? undefined
      : (parseQueryPeriod(normalized, options.todayISO, defaultDirection, true) ?? undefined)

  const tokens = tokenizeNormalized(normalized)
  const pockets = findPockets(normalized, options.state.pockets)
  const categories = scanCategoryEntities(normalized, tokens).categories
  const movementKindApplies =
    match.kind === 'breakdown' ||
    match.kind === 'events' ||
    match.kind === 'trend' ||
    match.kind === 'upcoming'
  const movementKind = movementKindApplies
    ? (baseInterpretation.parsed.entities.kind?.kind ?? 'expense')
    : undefined

  let query: QuerySpec = {
    kind: match.kind,
    ...(period !== undefined ? { period } : {}),
    ...(movementKind !== undefined ? { movementKind } : {}),
    ...(categories[0]?.category !== undefined ? { category: categories[0].category } : {}),
    ...(pockets[0]?.pocketId !== undefined ? { pocketId: pockets[0].pocketId } : {}),
    ...(match.kind === 'breakdown' ? { grouping: 'category' as const } : {}),
    ...(match.kind === 'trend' ? { grouping: 'month' as const } : {}),
    ...(match.kind === 'events' ? { grouping: 'none' as const } : {}),
    ...(match.kind === 'upcoming' ? { scope: 'registered' as const } : {}),
    ...(match.kind === 'breakdown' || match.kind === 'events' || match.kind === 'trend'
      ? { scope: 'paid' as const }
      : {}),
  }

  query = withPayPeriods(query, options.state, options.todayISO, options.payCycleDays)

  const projection =
    options.projection ??
    projectCashFlow(options.state, {
      startDateISO: options.todayISO,
      horizonDays: daysInTwelveMonthHorizon(options.todayISO),
    })
  const answer = buildAnswer(query, options.state, options.todayISO, projection, {
    budgets: options.budgets,
    triage: options.triage,
  })

  const parsed: ParseResult = {
    ...baseInterpretation.parsed,
    intent: intentForQueryKind(match.kind),
    confidence: Math.min(0.9, Math.max(0.65, match.score)),
    candidates: [],
    missing: [],
    query,
  }
  delete parsed.handoff
  return { parsed, candidates: [], query, answer }
}

/**
 * Patches only the missing category on deterministic movement candidates;
 * amounts, dates, pockets and registration mode remain untouched.
 */
export function applySemanticCategoryRoute(
  baseInterpretation: Interpretation,
  match: SemanticCategoryMatch,
  options: Pick<SemanticRouteOptions, 'state' | 'todayISO'>,
): Interpretation | null {
  const draftCandidates = baseInterpretation.parsed.candidates
  if (draftCandidates.length === 0) return null
  const updated: DraftCandidate[] = draftCandidates.map((candidate) => {
    if (candidate.draft.category !== undefined) return candidate
    const draft = {
      ...candidate.draft,
      category: match.category,
      provenance: { ...candidate.draft.provenance, category: 'default' as const },
    }
    const missing = validateDraft(draft)
    return {
      ...candidate,
      draft,
      missing,
      label: buildDraftLabel(draft, options.todayISO),
    }
  })
  const resolved = resolveCandidates(updated, {
    state: options.state,
    todayISO: options.todayISO,
  })
  return {
    ...baseInterpretation,
    parsed: {
      ...baseInterpretation.parsed,
      candidates: updated,
      missing: updated[0]?.missing ?? [],
    },
    candidates: resolved,
  }
}
