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

export type ViewAnswerMap = {
  'answer.metric.generic': MetricAnswerData & { detail?: undefined }
} & {
  [K in MetricDetail['kind'] as `answer.metric.${K}`]: MetricAnswerOf<K>
} & {
  [K in Exclude<ChatAnswer['kind'], 'metric'> as `answer.${K}`]: Extract<ChatAnswer, { kind: K }>
}

export type ViewId = keyof ViewAnswerMap

export type ResolvedAnswerView = {
  [K in ViewId]: { id: K; answer: ViewAnswerMap[K] }
}[ViewId]
