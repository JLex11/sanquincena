import type { ChatAnswer, QueryKind, QuerySpec } from '../../domain/chat/query/types'
import { queryDependsOnTriage } from './catalog/sessionPolicy'
import type { AssistantTurn } from './chatSessionTypes'

/**
 * Query kinds whose answer can be narrowed with the footer period/scope
 * shortcuts. Closed over QueryKind so a new query kind must decide explicitly.
 */
const ANSWER_FILTERABLE_QUERY_KINDS: { readonly [K in QueryKind]: boolean } = {
  compound: false,
  tool: false,
  movements: true,
  breakdown: true,
  trend: true,
  events: true,
  yields: false,
  balance: false,
  safe_to_spend: false,
  projection: false,
  upcoming: false,
  debts: false,
  receivables: false,
  briefing: false,
  what_if: false,
  goals: false,
  vehicle: false,
  payroll: false,
  budgets: false,
  inbox: false,
  receipts: false,
  affordability: false,
  net_worth: false,
  rate_comparison: false,
  income_split: false,
}

export function isAnswerFilter(source: QuerySpec, patch: Partial<QuerySpec>): boolean {
  if (!ANSWER_FILTERABLE_QUERY_KINDS[source.kind]) return false
  if (!patch.period && !patch.scope) return false
  // Period shortcuts also clear any previous comparison.
  return Object.entries(patch).every(
    ([key, value]) =>
      key === 'period' ||
      key === 'scope' ||
      ((key === 'compare' || key === 'comparePeriod') && value === undefined),
  )
}

export function replaceAnswer(
  turns: readonly AssistantTurn[],
  turnId: string,
  query: QuerySpec,
  answer: ChatAnswer,
  stateRevision: number,
  triageRevision?: string,
): AssistantTurn[] {
  return turns.map((turn) =>
    turn.id === turnId && turn.kind === 'answer'
      ? {
          ...turn,
          query,
          answer,
          inlinePaid: undefined,
          inlineCollections: undefined,
          inlineDebtPayment: undefined,
          stateRevision,
          ...(queryDependsOnTriage(query) && triageRevision !== undefined
            ? { triageRevision }
            : {}),
        }
      : turn,
  )
}
