import { describe, expect, test } from 'bun:test'
import type { ChatAnswer, QuerySpec } from '../../../domain/chat/query/types'
import { isAnswerFilter, replaceAnswer } from '../answerFilters'
import { fromStoredTurns, restoreQueryContext, toStoredTurns } from '../chatHistoryMapping'
import type { AssistantTurn } from '../chatSessionTypes'
import { quickPeriodChips } from '../components/answer/answerChips'

const source: QuerySpec = { kind: 'movements', movementKind: 'expense', category: 'Comida' }
const periodPatch = quickPeriodChips(
  { startISO: '2026-12-01', endISO: '2026-12-17' },
  '2026-12-17',
).find((chip) => chip.label === 'Mes pasado')!.patch
const filtered = { ...source, ...periodPatch }
const metric: ChatAnswer = {
  kind: 'metric',
  title: 'Gastos',
  overline: 'Diciembre',
  amount: 5000,
  caption: '1 movimiento',
  filter: {},
}
const empty: ChatAnswer = {
  kind: 'clarify',
  title: 'Sin movimientos',
  body: 'Sin gastos en noviembre',
  suggestions: [{ label: 'Incluir pendientes', patch: { scope: 'all' } }],
}
const turns: AssistantTurn[] = [
  { id: 'q', kind: 'user', text: 'Gastos en comida este mes' },
  {
    id: 'a',
    kind: 'answer',
    queryText: 'Gastos en comida este mes',
    query: source,
    answer: metric,
    stateRevision: 1,
  },
]

describe('answer filters', () => {
  test('period and scope shortcuts cannot overwrite a compound turn', () => {
    const query: QuerySpec = { kind: 'compound', queries: [source, filtered] }
    expect(isAnswerFilter(query, periodPatch)).toBe(false)
    expect(isAnswerFilter(query, { scope: 'paid' })).toBe(false)
  })

  test('period and scope shortcuts edit the existing query, including empty results', () => {
    for (const kind of ['movements', 'breakdown', 'events', 'trend'] as const) {
      expect(isAnswerFilter({ kind }, periodPatch)).toBe(true)
    }
    expect(isAnswerFilter(filtered, empty.suggestions[0]!.patch)).toBe(true)
    expect(isAnswerFilter(filtered, { scope: 'paid' })).toBe(true)
  })

  test('new views, comparisons and disambiguation remain separate questions', () => {
    for (const patch of [
      { kind: 'events' },
      { kind: 'breakdown', grouping: 'category' },
      { compare: 'previous_period' },
      { compare: undefined, comparePeriod: undefined },
      { movementKind: 'income' },
      { ...periodPatch, kind: 'events' },
    ] satisfies Partial<QuerySpec>[]) {
      expect(isAnswerFilter(source, patch)).toBe(false)
    }
  })

  test('keeps the question, updates the same answer and restores the filtered context', () => {
    const next = replaceAnswer(turns, 'a', filtered, empty, 2)
    expect(next).toHaveLength(2)
    expect(next[0]).toBe(turns[0])
    expect(next[1]).toMatchObject({ id: 'a', query: filtered, answer: empty, stateRevision: 2 })
    const restored = fromStoredTurns(toStoredTurns(next), () => empty, 3)
    expect(restoreQueryContext(restored)).toEqual({ lastQuery: filtered, history: [filtered] })
    expect(filtered.period?.id).toBe('last_month')
    expect(filtered.category).toBe('Comida')
  })

  test('filtering an older card preserves newer answers and their follow-up priority', () => {
    const latest: QuerySpec = { kind: 'balance' }
    const list: AssistantTurn[] = [
      ...turns,
      {
        id: 'b',
        kind: 'answer',
        query: latest,
        queryText: 'Saldo',
        answer: metric,
        stateRevision: 1,
      },
    ]
    const next = replaceAnswer(list, 'a', filtered, empty, 2)
    expect(next[2]).toBe(list[2])
    expect(restoreQueryContext(next)).toEqual({ lastQuery: latest, history: [latest, filtered] })
  })
})
