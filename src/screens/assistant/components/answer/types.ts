import type { AnswerFilter, QuerySpec } from '../../../../domain/chat/query/types'

export type AnswerSuggestionHandler = (patch: Partial<QuerySpec>) => void
export type AnswerFilterHandler = (filter: AnswerFilter) => void

export interface AnswerHandlers {
  onSuggestion?: AnswerSuggestionHandler
  onOpenFilter?: AnswerFilterHandler
}
