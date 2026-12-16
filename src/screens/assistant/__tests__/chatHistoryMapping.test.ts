import { describe, expect, test } from 'bun:test'
import type { ChatAnswer, QuerySpec } from '../../../domain/chat/query/types'
import type { ChatReceipt } from '../../../domain/chat/receipt'
import type { ChatStoredTurn, MovementCardModel } from '../../../domain/chat/session'
import {
  fromStoredTurns,
  MAX_QUERY_HISTORY,
  queryHistoryKey,
  restoreQueryContext,
  toStoredTurns,
} from '../chatHistoryMapping'
import type { AssistantTurn } from '../chatSessionTypes'

const ANSWER = { kind: 'metric' } as unknown as ChatAnswer
const QUERY: QuerySpec = { kind: 'movements' }
const RECEIPT: ChatReceipt = {
  summary: 'Registrado · Almuerzo',
  undo: { kind: 'delete_rule', ruleId: 'r1' },
}
const MOVEMENT: MovementCardModel = {
  amountLabel: '$ 45.000',
  amountTone: 'neutral',
  title: 'Almuerzo',
  titleMuted: false,
  metaParts: [],
  kindAssumed: false,
}

function answerTurn(id: string, query: QuerySpec, stateRevision = 3): AssistantTurn {
  return {
    id,
    kind: 'answer',
    answer: ANSWER,
    query,
    queryText: '¿cuánto gasté?',
    stateRevision,
  }
}

describe('toStoredTurns', () => {
  test('drops derived answers and transient receipt fields', () => {
    const turns: AssistantTurn[] = [
      { id: 'u', kind: 'user', text: 'Hola' },
      {
        id: 'a',
        kind: 'answer',
        answer: ANSWER,
        query: QUERY,
        queryText: '¿cuánto gasté?',
        stateRevision: 3,
        reference: 'recall',
      },
      {
        id: 'r',
        kind: 'receipt',
        receipt: RECEIPT,
        label: 'Almuerzo',
        undone: false,
        historical: true,
        refreshTurnId: 'a',
        enterFrom: { x: 1, y: 2 },
        movement: MOVEMENT,
      },
      { id: 'n', kind: 'note', tone: 'warning', title: 'T', body: 'B' },
      { id: 's', kind: 'receipts', itemIds: ['x'] },
    ]

    expect(toStoredTurns(turns)).toEqual([
      { id: 'u', kind: 'user', text: 'Hola' },
      { id: 'a', kind: 'answer', query: QUERY, queryText: '¿cuánto gasté?', reference: 'recall' },
      {
        id: 'r',
        kind: 'receipt',
        receipt: RECEIPT,
        label: 'Almuerzo',
        undone: false,
        historical: true,
        movement: MOVEMENT,
      },
      { id: 'n', kind: 'note', tone: 'warning', title: 'T', body: 'B' },
      { id: 's', kind: 'receipts', itemIds: ['x'] },
    ])
  })
})

describe('fromStoredTurns', () => {
  test('rebuilds answers with the current revision', () => {
    const stored: ChatStoredTurn[] = [
      { id: 'a', kind: 'answer', query: QUERY, queryText: '¿cuánto gasté?', reference: 'events' },
    ]
    const rebuilt = fromStoredTurns(stored, () => ANSWER, 9)

    expect(rebuilt).toEqual([
      {
        id: 'a',
        kind: 'answer',
        answer: ANSWER,
        query: QUERY,
        queryText: '¿cuánto gasté?',
        stateRevision: 9,
        reference: 'events',
      },
    ])
  })

  test('marks archived receipts as historical', () => {
    const stored: ChatStoredTurn[] = [
      { id: 'r', kind: 'receipt', receipt: RECEIPT, label: 'Almuerzo', undone: false },
    ]
    const rebuilt = fromStoredTurns(stored, () => ANSWER, 1, { historical: true })

    expect(rebuilt[0]).toMatchObject({ kind: 'receipt', historical: true })
  })

  test('replaces an unrebuildable answer with a note', () => {
    const stored: ChatStoredTurn[] = [
      { id: 'a', kind: 'answer', query: QUERY, queryText: '¿cuánto gasté?' },
    ]
    const rebuilt = fromStoredTurns(
      stored,
      () => {
        throw new Error('boom')
      },
      1,
    )

    expect(rebuilt).toEqual([
      {
        id: 'a',
        kind: 'note',
        tone: 'warning',
        title: 'Respuesta no disponible',
        body: 'No se pudo reconstruir esta respuesta con los datos actuales.',
      },
    ])
  })
})

describe('restoreQueryContext', () => {
  test('returns the newest query first and dedupes equivalent specs', () => {
    const month: QuerySpec = {
      kind: 'movements',
      period: {
        id: 'this_month',
        startISO: '2026-12-01',
        endISO: '2026-12-31',
        label: 'Diciembre',
        direction: 'current',
      },
    }
    const breakdown: QuerySpec = { kind: 'breakdown' }
    const turns: AssistantTurn[] = [
      answerTurn('a1', month),
      answerTurn('a2', breakdown),
      answerTurn('a3', { ...month }),
    ]

    expect(restoreQueryContext(turns)).toEqual({
      lastQuery: month,
      history: [month, breakdown],
    })
  })

  test('caps the restored history', () => {
    const turns = Array.from({ length: MAX_QUERY_HISTORY + 2 }, (_, index) =>
      answerTurn(`a${index}`, { kind: 'movements', category: `cat-${index}` }),
    )
    const context = restoreQueryContext(turns)

    expect(context.history).toHaveLength(MAX_QUERY_HISTORY)
    const last = turns[turns.length - 1]
    expect(last?.kind).toBe('answer')
    if (last?.kind === 'answer') {
      expect(context.lastQuery).toEqual(last.query)
    }
  })
})

describe('queryHistoryKey', () => {
  test('keeps daily and cycle questions separate', () => {
    expect(queryHistoryKey({ kind: 'safe_to_spend', dailySpending: true })).not.toBe(
      queryHistoryKey({ kind: 'safe_to_spend' }),
    )
  })
  test('collapses specs that only differ in key order or label', () => {
    const a: QuerySpec = { kind: 'movements', category: 'Comida', scope: 'paid' }
    const b: QuerySpec = { scope: 'paid', category: 'Comida', kind: 'movements' }
    expect(queryHistoryKey(a)).toBe(queryHistoryKey(b))
  })
})
