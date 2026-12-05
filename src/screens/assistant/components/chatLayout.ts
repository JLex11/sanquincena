import type { ChatCandidate } from '../../../domain/chat/types'

export const CHAT_MAX_BUBBLE_WIDTH = '86%'

/** Window-space top-left corner of the live preview when the person committed it. */
export interface ChatCardFlight {
  x: number
  y: number
}

interface CardFrame {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Translation that puts a freshly inserted receipt where the preview card was,
 * so the receipt can animate up into its place. Returns null while the row has
 * not been laid out yet, so the caller can wait a frame instead of jumping.
 */
export function flightOffset(from: ChatCardFlight, to: CardFrame): { x: number; y: number } | null {
  if (to.width <= 0 || to.height <= 0) return null
  return { x: from.x - to.x, y: from.y - to.y }
}

export const CHAT_BUTTON_SIZE = 44
export const CHAT_INPUT_LINE_HEIGHT = 24
export const CHAT_INPUT_MAX_LINES = 4

/** Stable key for a suggestion so edited drafts do not remount the whole card. */
export function candidateIdentity(candidate: ChatCandidate): string {
  const draft = candidate.draft
  return [
    candidate.intent,
    candidate.intent === 'mark_paid' ? candidate.ruleId : '',
    candidate.intent === 'mark_paid' ? candidate.occurrenceKey : '',
    draft.kind,
    draft.amount ?? '',
    draft.frequency,
    draft.startDateISO ?? '',
    draft.title ?? '',
    draft.category ?? '',
    draft.pocketId,
  ].join('|')
}
