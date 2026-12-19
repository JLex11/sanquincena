import type { ChatAnswer, MetricDetail } from '../chat/query/types'

export type MetricAnswerData = Extract<ChatAnswer, { kind: 'metric' }>

type MetricDetailOf<K extends MetricDetail['kind']> = MetricDetail extends infer D
  ? D extends { kind: infer Kind }
    ? K extends Kind
      ? Omit<D, 'kind'> & { kind: K }
      : never
    : never
  : never

export type MetricAnswerOf<K extends MetricDetail['kind']> = MetricAnswerData & {
  detail: MetricDetailOf<K>
}

export type ViewId =
  | 'answer.metric.generic'
  | 'answer.metric.tool'
  | 'answer.metric.vehicle'
  | 'answer.metric.goals'
  | 'answer.metric.balance'
  | 'answer.metric.movements'
  | 'answer.metric.available'
  | 'answer.metric.briefing'
  | 'answer.metric.simulation'
  | 'answer.metric.affordability'
  | 'answer.metric.net_worth'
  | 'answer.metric.rate_comparison'
  | 'answer.metric.income_split'
  | 'answer.breakdown'
  | 'answer.trend'
  | 'answer.comparison'
  | 'answer.events'
  | 'answer.projection'
  | 'answer.debts'
  | 'answer.receivables'
  | 'answer.inbox'
  | 'answer.receipts'
  | 'answer.clarify'

/** Exact answer subtype owned by each render recipe. */
export interface ViewAnswerMap {
  'answer.metric.generic': MetricAnswerData & { detail?: undefined }
  'answer.metric.tool': MetricAnswerOf<'tool'>
  'answer.metric.vehicle': MetricAnswerOf<'vehicle'>
  'answer.metric.goals': MetricAnswerOf<'goals'>
  'answer.metric.balance': MetricAnswerOf<'balance'>
  'answer.metric.movements': MetricAnswerOf<'movements'>
  'answer.metric.available': MetricAnswerOf<'available'>
  'answer.metric.briefing': MetricAnswerOf<'briefing'>
  'answer.metric.simulation': MetricAnswerOf<'simulation'>
  'answer.metric.affordability': MetricAnswerOf<'affordability'>
  'answer.metric.net_worth': MetricAnswerOf<'net_worth'>
  'answer.metric.rate_comparison': MetricAnswerOf<'rate_comparison'>
  'answer.metric.income_split': MetricAnswerOf<'income_split'>
  'answer.breakdown': Extract<ChatAnswer, { kind: 'breakdown' }>
  'answer.trend': Extract<ChatAnswer, { kind: 'trend' }>
  'answer.comparison': Extract<ChatAnswer, { kind: 'comparison' }>
  'answer.events': Extract<ChatAnswer, { kind: 'events' }>
  'answer.projection': Extract<ChatAnswer, { kind: 'projection' }>
  'answer.debts': Extract<ChatAnswer, { kind: 'debts' }>
  'answer.receivables': Extract<ChatAnswer, { kind: 'receivables' }>
  'answer.inbox': Extract<ChatAnswer, { kind: 'inbox' }>
  'answer.receipts': Extract<ChatAnswer, { kind: 'receipts' }>
  'answer.clarify': Extract<ChatAnswer, { kind: 'clarify' }>
}

/** Discriminated pair whose id and answer stay correlated after resolution. */
export type ResolvedAnswerView = {
  [K in ViewId]: { id: K; answer: ViewAnswerMap[K] }
}[ViewId]
