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
  /** Archived history turns stay strictly read-only. */
  readOnly?: boolean
}

/** Each answer view renders its heading above the bordered card surface via AnswerFrame. */
export function AnswerCard({ answer, debts, todayISO, readOnly, ...handlers }: AnswerCardProps) {
  return renderAnswerView(resolveAnswerView(answer), { handlers, debts, todayISO, readOnly })
}
