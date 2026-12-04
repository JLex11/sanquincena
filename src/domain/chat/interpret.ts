import type { FinancialState } from '../types'
import { type ParseOptions, parseChatMessage } from './parse'
import { resolveCandidates } from './resolve'
import type { ChatCandidate, ParseResult } from './types'

export interface InterpretOptions extends ParseOptions {
  state: FinancialState
}

export interface Interpretation {
  parsed: ParseResult
  /** Candidates already matched against the user's rules and history. */
  candidates: ChatCandidate[]
}

/**
 * Single entry point for the chat core: text in, ranked executable suggestions
 * out. Pure and synchronous, so it can run on every keystroke.
 */
export function interpretChatMessage(input: string, options: InterpretOptions): Interpretation {
  const parsed = parseChatMessage(input, { todayISO: options.todayISO })
  const candidates = resolveCandidates(parsed.candidates, {
    state: options.state,
    todayISO: options.todayISO,
  })
  return { parsed, candidates }
}
