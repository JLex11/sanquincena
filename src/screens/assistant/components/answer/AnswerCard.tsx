import { resolveAnswerView } from '../../../../domain/assistantViews'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import type { Debt } from '../../../../domain/types'
import { renderAnswerView } from '../../catalog/views'
import type { AnswerHandlers } from './types'

export interface AnswerCardProps extends AnswerHandlers {
  answer: ChatAnswer
  /** Full debt records for the inline extra-payment estimate, when available. */
  debts?: readonly Debt[]
  /** Reference date for the extra-payment estimate. Defaults to today. */
  todayISO?: string
}

/** The conversation owns the surface and page margins for every answer. */
export function AnswerCard({ answer, debts, todayISO, ...handlers }: AnswerCardProps) {
  return renderAnswerView(resolveAnswerView(answer), { handlers, debts, todayISO })
}
