import { daysInTwelveMonthHorizon } from '../format'
import { projectCashFlow } from '../projection'
import type { FinancialState, ProjectionResult } from '../types'
import { splitChainedClausesDetailed } from './clauses'
import { type ParseOptions, parseChatMessage } from './parse'
import { buildAnswer, buildSpecComparison } from './query/engine'
import { parseFollowUp } from './query/followUp'
import { resolveQueryReference } from './query/reference'
import type { ChatAnswer, QueryReferenceKind, QuerySpec } from './query/types'
import { resolveCandidates } from './resolve'
import type { ChatCandidate, ParseResult } from './types'

export interface InterpretOptions extends ParseOptions {
  state: FinancialState
  /** Reuse the store's projection; otherwise a 12-month one is computed. */
  projection?: ProjectionResult
  /**
   * Previous query in the conversation. When present, short fragments such as
   * «y el mes pasado» patch it instead of starting a new query.
   */
  lastQuery?: QuerySpec
  /** Most recent queries first; enables «la anterior», «eso» and comparisons. */
  queryHistory?: readonly QuerySpec[]
}

export interface Interpretation {
  parsed: ParseResult
  /** Candidates already matched against the user's rules and history. */
  candidates: ChatCandidate[]
  /** Query contract resolved from the text, when the intent is a query. */
  query?: QuerySpec
  /** Answer computed from the state, ready to render as a frozen turn. */
  answer?: ChatAnswer
  /** Patch applied to the previous query, when this was a follow-up. */
  followUp?: Partial<QuerySpec>
  /** Set when the text referred to an earlier query instead of a new one. */
  reference?: QueryReferenceKind
  /**
   * Present when the input chained 2+ independent operations (e.g. multiple
   * expenses, income + transfer, or action + query). Each step is interpreted
   * independently in order.
   */
  steps?: Interpretation[]
}

function interpretSingleMessage(
  input: string,
  options: InterpretOptions,
  preParsed?: ParseResult,
): Interpretation {
  const parsed =
    preParsed ??
    parseChatMessage(input, {
      todayISO: options.todayISO,
      pockets: options.state.pockets,
    })
  const projection = () =>
    options.projection ??
    projectCashFlow(options.state, {
      startDateISO: options.todayISO,
      horizonDays: daysInTwelveMonthHorizon(options.todayISO),
    })

  // A short reference to an earlier turn wins over a follow-up: «la anterior»
  // must never be read as a patch of the current query. Both run before
  // candidates so fragments never become a half-filled movement draft.
  const queryHistory = options.queryHistory ?? (options.lastQuery ? [options.lastQuery] : [])
  const reference = resolveQueryReference(parsed.normalized, queryHistory, options.todayISO, {
    alreadyNormalized: true,
  })
  if (reference) {
    if (reference.kind === 'recall' || reference.kind === 'events') {
      const query = reference.query
      const answer = buildAnswer(query, options.state, options.todayISO, projection())
      parsed.query = query
      return { parsed, candidates: [], query, answer, reference: reference.kind }
    }

    const answer = buildSpecComparison(
      reference.current,
      reference.previous,
      options.state,
      options.todayISO,
      projection(),
    )
    if (answer) {
      const query = reference.current
      parsed.query = query
      return { parsed, candidates: [], query, answer, reference: reference.kind }
    }
    // An unusable comparison falls through to the normal follow-up handling.
  }

  const followUp = options.lastQuery
    ? parseFollowUp(parsed.normalized, options.lastQuery, options.todayISO, options.state.pockets, {
        alreadyNormalized: true,
      })
    : null
  if (options.lastQuery && followUp) {
    const query: QuerySpec = { ...options.lastQuery, ...followUp }
    const answer = buildAnswer(query, options.state, options.todayISO, projection())
    parsed.query = query
    return { parsed, candidates: [], query, answer, followUp }
  }

  const candidates = resolveCandidates(parsed.candidates, {
    state: options.state,
    todayISO: options.todayISO,
  })

  if (!parsed.query) return { parsed, candidates }

  const answer = buildAnswer(parsed.query, options.state, options.todayISO, projection())
  return { parsed, candidates, query: parsed.query, answer }
}

/**
 * Single entry point for the chat core: text in, ranked executable suggestions
 * and a ready query answer out. Pure and synchronous, so it can run on every
 * keystroke.
 */
export function interpretChatMessage(input: string, options: InterpretOptions): Interpretation {
  const split = splitChainedClausesDetailed(
    input,
    options.todayISO,
    options.state.pockets,
  )
  if (split !== null) {
    const steps = split.clauses.map((clause, index) =>
      interpretSingleMessage(
        clause,
        options,
        clause === split.rawClauses[index] ? split.parsedClauses[index] : undefined,
      ),
    )
    const primary = steps[0]!
    const candidates: ChatCandidate[] = []
    for (let index = 0; index < steps.length; index += 1) {
      const top = steps[index]?.candidates[0]
      if (top) candidates.push({ ...top, id: `s${index + 1}-${top.id}` })
    }
    const queryStep = steps.find((step) => step.query !== undefined && step.answer !== undefined)
    return {
      parsed: primary.parsed,
      candidates,
      ...(queryStep?.query !== undefined ? { query: queryStep.query } : {}),
      ...(queryStep?.answer !== undefined ? { answer: queryStep.answer } : {}),
      steps,
    }
  }

  return interpretSingleMessage(input, options)
}
