import { daysInTwelveMonthHorizon } from '../format'
import { projectCashFlow } from '../projection'
import type { FinancialState, ProjectionResult } from '../types'
import { type ParseOptions, parseChatMessage } from './parse'
import { buildAnswer } from './query/engine'
import type { ChatAnswer, QuerySpec } from './query/types'
import { resolveCandidates } from './resolve'
import type { ChatCandidate, ParseResult } from './types'

export interface InterpretOptions extends ParseOptions {
  state: FinancialState
  /** Reuse the store's projection; otherwise a 12-month one is computed. */
  projection?: ProjectionResult
}

export interface Interpretation {
  parsed: ParseResult
  /** Candidates already matched against the user's rules and history. */
  candidates: ChatCandidate[]
  /** Query contract resolved from the text, when the intent is a query. */
  query?: QuerySpec
  /** Answer computed from the state, ready to render as a frozen turn. */
  answer?: ChatAnswer
}

/**
 * Single entry point for the chat core: text in, ranked executable suggestions
 * and a ready query answer out. Pure and synchronous, so it can run on every
 * keystroke.
 */
export function interpretChatMessage(input: string, options: InterpretOptions): Interpretation {
  const parsed = parseChatMessage(input, { todayISO: options.todayISO })
  const candidates = resolveCandidates(parsed.candidates, {
    state: options.state,
    todayISO: options.todayISO,
  })

  if (!parsed.query) return { parsed, candidates }

  const projection =
    options.projection ??
    projectCashFlow(options.state, {
      startDateISO: options.todayISO,
      horizonDays: daysInTwelveMonthHorizon(options.todayISO),
    })
  const answer = buildAnswer(parsed.query, options.state, options.todayISO, projection)
  return { parsed, candidates, query: parsed.query, answer }
}
