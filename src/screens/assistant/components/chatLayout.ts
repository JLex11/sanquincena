import type { ChatCandidate } from '../../../domain/chat/types'

export const CHAT_MAX_BUBBLE_WIDTH = '86%'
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
