import type { ChatAnswer, MetricDetail } from '../chat/query/types'
import type { ResolvedAnswerView, ViewId } from './viewAnswerMap'

const ANSWER_KIND_VIEWS: Record<Exclude<ChatAnswer['kind'], 'metric'>, ViewId> = {
  breakdown: 'answer.breakdown',
  trend: 'answer.trend',
  comparison: 'answer.comparison',
  events: 'answer.events',
  projection: 'answer.projection',
  debts: 'answer.debts',
  receivables: 'answer.receivables',
  inbox: 'answer.inbox',
  receipts: 'answer.receipts',
  clarify: 'answer.clarify',
}

const METRIC_DETAIL_VIEWS: Record<MetricDetail['kind'], ViewId> = {
  tool: 'answer.metric.tool',
  vehicle: 'answer.metric.vehicle',
  goals: 'answer.metric.goals',
  balance: 'answer.metric.balance',
  movements: 'answer.metric.movements',
  available: 'answer.metric.available',
  briefing: 'answer.metric.briefing',
  simulation: 'answer.metric.simulation',
  affordability: 'answer.metric.affordability',
  net_worth: 'answer.metric.net_worth',
  rate_comparison: 'answer.metric.rate_comparison',
  income_split: 'answer.metric.income_split',
}

export function resolveViewId(answer: ChatAnswer): ViewId {
  if (answer.kind === 'metric') {
    return answer.detail === undefined
      ? 'answer.metric.generic'
      : METRIC_DETAIL_VIEWS[answer.detail.kind]
  }
  return ANSWER_KIND_VIEWS[answer.kind]
}

/**
 * Resolves the render recipe for an answer. The single assertion is the
 * audited correlation point between the closed view id and its answer subtype;
 * tests cover every ChatAnswer discriminant and metric detail kind.
 */
export function resolveAnswerView(answer: ChatAnswer): ResolvedAnswerView {
  const id = resolveViewId(answer)
  return { id, answer } as ResolvedAnswerView
}
