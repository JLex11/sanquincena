import type { ChatAnswer, QuerySpec } from '../../domain/chat/query/types'
import type { AssistantTurn } from './chatSessionTypes'

export function isAnswerFilter(source: QuerySpec, patch: Partial<QuerySpec>): boolean {
  if (!['movements', 'events', 'breakdown', 'trend'].includes(source.kind)) return false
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
          ...((query.kind === 'inbox' || query.kind === 'receipts') && triageRevision !== undefined
            ? { triageRevision }
            : {}),
        }
      : turn,
  )
}
