import type { MovementRecord } from '../../state/movementRegistry'

/** An override is valid for the record shown, even if another capture arrived while reviewing. */
export function matchesReviewedDuplicate(
  current: MovementRecord,
  reviewed: MovementRecord | null,
): boolean {
  return (
    reviewed !== null &&
    current.sourceKind === reviewed.sourceKind &&
    current.sourceId === reviewed.sourceId &&
    current.recordedAtISO === reviewed.recordedAtISO &&
    current.amount === reviewed.amount &&
    current.occurredAtISO === reviewed.occurredAtISO
  )
}
