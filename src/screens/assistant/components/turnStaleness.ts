import { queryDependsOnTriage } from '../catalog/sessionPolicy'
import type { AssistantTurn } from '../chatSessionTypes'

export interface AssistantTurnItemData {
  turn: AssistantTurn
  /**
   * Whether the frozen answer was computed before the current store revision.
   * Kept as a boolean inside the list data so rows that did not become stale
   * keep the same content and are not re-bound on every commit.
   */
  stale: boolean
  /** Archived block: answer and receipt actions are hidden. */
  readOnly?: boolean
}

export interface AssistantTurnListItem {
  key: string
  type: 'turn'
  data: AssistantTurnItemData
}

export function isAnswerTurnStale(
  turn: AssistantTurn,
  stateRevision: number,
  triageRevision?: string,
  freshTurnIds?: ReadonlySet<string>,
): boolean {
  if (turn.kind !== 'answer') return false
  if (freshTurnIds?.has(turn.id)) return false
  if (turn.stateRevision !== stateRevision) return true
  return queryDependsOnTriage(turn.query) && turn.triageRevision !== triageRevision
}

export function buildAssistantTurnItems(
  turns: readonly AssistantTurn[],
  stateRevision: number,
  readOnly = false,
  triageRevision?: string,
  freshTurnIds?: ReadonlySet<string>,
): AssistantTurnListItem[] {
  return turns.map((turn) => ({
    key: turn.id,
    type: 'turn',
    data: {
      turn,
      stale: isAnswerTurnStale(turn, stateRevision, triageRevision, freshTurnIds),
      ...(readOnly ? { readOnly: true } : {}),
    },
  }))
}

/** Rebind recycled rows when the turn, freshness or available actions change. */
export function isTurnItemContentEqual(
  previous: AssistantTurnItemData,
  next: AssistantTurnItemData,
): boolean {
  return (
    previous.turn === next.turn &&
    previous.stale === next.stale &&
    previous.readOnly === next.readOnly
  )
}
