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
): boolean {
  if (turn.kind !== 'answer') return false
  if (turn.stateRevision !== stateRevision) return true
  const isTriage = turn.query.kind === 'inbox' || turn.query.kind === 'receipts'
  return isTriage && turn.triageRevision !== triageRevision
}

export function buildAssistantTurnItems(
  turns: readonly AssistantTurn[],
  stateRevision: number,
  readOnly = false,
  triageRevision?: string,
): AssistantTurnListItem[] {
  return turns.map((turn) => ({
    key: turn.id,
    type: 'turn',
    data: {
      turn,
      stale: isAnswerTurnStale(turn, stateRevision, triageRevision),
      ...(readOnly ? { readOnly: true } : {}),
    },
  }))
}

/** Content equality for the recycled list: only a new turn or a stale flip re-binds. */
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

export interface TurnItemLike {
  key: string
  data: AssistantTurnItemData
}

/**
 * Indices of rows appended when the new list keeps every previous row with the
 * same content. Returns null when anything else changed, so the caller falls
 * back to a full diff (stale flags, edits, undo, slicing old turns).
 */
export function appendedTurnIndexes(
  previous: readonly TurnItemLike[],
  next: readonly TurnItemLike[],
): number[] | null {
  if (next.length <= previous.length) return null
  for (let index = 0; index < previous.length; index += 1) {
    const before = previous[index]
    const after = next[index]
    if (
      before === undefined ||
      after === undefined ||
      before.key !== after.key ||
      !isTurnItemContentEqual(before.data, after.data)
    ) {
      return null
    }
  }
  const appended: number[] = []
  for (let index = previous.length; index < next.length; index += 1) {
    appended.push(index)
  }
  return appended
}
