import type { ChatAnswer } from '../chat/query/types'
import type { ResolvedAnswerView, ViewId } from './viewAnswerMap'

export function resolveViewId(answer: ChatAnswer): ViewId {
  return answer.kind === 'metric'
    ? `answer.metric.${answer.detail?.kind ?? 'generic'}`
    : `answer.${answer.kind}`
}

/** The mapped type and the runtime id use the same discriminants. */
export function resolveAnswerView(answer: ChatAnswer): ResolvedAnswerView {
  return { id: resolveViewId(answer), answer } as ResolvedAnswerView
}
