export const QUERY_SOURCES = ['query.1', 'query.2', 'query.3', 'query.4'] as const
export type QuerySource = (typeof QUERY_SOURCES)[number]

export interface CompoundValue {
  label: string
  amount: number
  caption?: string
  tone?: 'positive' | 'negative' | 'default'
}

export interface CompoundNote {
  label: string
  text: string
}

/** A single frozen result projected into data the multi-query planner may bind. */
export interface QueryFacts {
  label: string
  primary?: CompoundValue
  secondary?: CompoundValue
  rows: CompoundValue[]
  note?: CompoundNote
  hasDetail: boolean
}

export interface CompoundModel {
  title: string
  hero?: CompoundValue
  metrics: CompoundValue[]
  comparison: CompoundValue[]
  rows: CompoundValue[]
  notes: CompoundNote[]
  details: { index: number; label: string }[]
}
