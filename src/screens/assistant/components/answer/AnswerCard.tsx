import { resolveAnswerView, resolvePresentation } from '../../../../domain/assistantViews'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import type { Debt } from '../../../../domain/types'
import { renderAnswerView } from '../../catalog/views'
import type { AnswerHandlers } from './types'

export interface AnswerCardProps extends AnswerHandlers {
  presentation?: unknown
  answer: ChatAnswer
  /** Full debt records for the inline extra-payment estimate, when available. */
  debts?: readonly Debt[]
  /** Reference date for the extra-payment estimate. Defaults to today. */
  todayISO?: string
  /** Archived history turns stay strictly read-only. */
  readOnly?: boolean
}

/** Each answer view renders its heading above the bordered card surface via AnswerFrame. */
export function AnswerCard({
  answer,
  debts,
  todayISO,
  readOnly,
  presentation,
  ...handlers
}: AnswerCardProps) {
  const view = resolveAnswerView(answer)
  const spec = resolvePresentation(
    view,
    {
      readOnly,
      suggestions: !!handlers.onSuggestion,
      filter: !!handlers.onOpenFilter,
    },
    presentation,
  )
  return renderAnswerView(view, { handlers, debts, todayISO, readOnly }, spec)
}
