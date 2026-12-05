import type { AnswerEvent, AnswerFilter, QuerySpec } from '../../../../domain/chat/query/types'

export type AnswerSuggestionHandler = (patch: Partial<QuerySpec>) => void
export type AnswerFilterHandler = (filter: AnswerFilter) => void
export type AnswerMarkPaidHandler = (event: AnswerEvent) => void

export interface AnswerHandlers {
  onSuggestion?: AnswerSuggestionHandler
  onOpenFilter?: AnswerFilterHandler
  onMarkPaid?: AnswerMarkPaidHandler
}
