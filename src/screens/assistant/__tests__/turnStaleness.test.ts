import { describe, expect, test } from 'bun:test'
import type { ChatAnswer, QuerySpec } from '../../../domain/chat/query/types'
import {
  type AssistantTurnItemData,
  buildAssistantTurnItems,
  isAnswerTurnStale,
  isTurnItemContentEqual,
} from '../components/turnStaleness'
import type { AssistantTurn } from '../useChatSession'

const answerStub = { kind: 'spending' } as unknown as ChatAnswer
const queryStub = { kind: 'spending' } as unknown as QuerySpec

function answerTurn(id: string, stateRevision: number): AssistantTurn {
  return {
    id,
    kind: 'answer',
    answer: answerStub,
    query: queryStub,
    queryText: '¿cuánto gasté?',
    stateRevision,
  }
}

function userTurn(id: string): AssistantTurn {
  return { id, kind: 'user', text: 'hola' }
}

describe('isAnswerTurnStale', () => {
  test('an answer is fresh while its revision matches the store', () => {
    expect(isAnswerTurnStale(answerTurn('a', 4), 4)).toBe(false)
  })

  test('an answer is stale once the store moved on', () => {
    expect(isAnswerTurnStale(answerTurn('a', 4), 5)).toBe(true)
  })

  test('turns without a frozen answer are never stale', () => {
    expect(isAnswerTurnStale(userTurn('u'), 9)).toBe(false)
    expect(isAnswerTurnStale({ id: 'n', kind: 'note', title: 'T', body: 'B' }, 9)).toBe(false)
    expect(isAnswerTurnStale({ id: 'r', kind: 'receipts', itemIds: ['x'] }, 9)).toBe(false)
  })
})

describe('buildAssistantTurnItems', () => {
  test('marks each answer with its own staleness', () => {
    const turns = [userTurn('u1'), answerTurn('a1', 1), answerTurn('a2', 3)]
    const items = buildAssistantTurnItems(turns, 3)
    expect(items.map((item) => item.key)).toEqual(['u1', 'a1', 'a2'])
    expect(items.map((item) => item.data.stale)).toEqual([false, true, false])
    expect(items.map((item) => item.data.turn)).toEqual(turns)
  })

  test('triage answers go stale when the triage revision moves, money answers do not', () => {
    const triageTurn: AssistantTurn = {
      id: 't1',
      kind: 'answer',
      answer: answerStub,
      query: { kind: 'inbox' } as QuerySpec,
      queryText: '¿Qué mensajes tengo en la bandeja?',
      stateRevision: 3,
      triageRevision: 'rev-1',
    }
    expect(isAnswerTurnStale(triageTurn, 3, 'rev-1')).toBe(false)
    expect(isAnswerTurnStale(triageTurn, 3, 'rev-2')).toBe(true)
    expect(isAnswerTurnStale(answerTurn('a1', 3), 3, 'rev-2')).toBe(false)
    const items = buildAssistantTurnItems([triageTurn], 3, false, 'rev-2')
    expect(items[0]?.data.stale).toBe(true)
  })

  test('a later revision flips only the rows whose answer was refreshed', () => {
    const turns = [answerTurn('a1', 1), answerTurn('a2', 2)]
    const before = buildAssistantTurnItems(turns, 2)
    const after = buildAssistantTurnItems(turns, 3)
    expect(before.map((item) => item.data.stale)).toEqual([true, false])
    expect(after.map((item) => item.data.stale)).toEqual([true, true])

    const refreshed = turns.map((turn) =>
      turn.kind === 'answer' && turn.id === 'a2' ? { ...turn, stateRevision: 3 } : turn,
    )
    const rebuilt = buildAssistantTurnItems(refreshed, 3)
    expect(rebuilt.map((item) => item.data.stale)).toEqual([true, false])
  })

  test('existing turns retain their identity and content when either end grows', () => {
    const baseTurns = [userTurn('u1'), answerTurn('a1', 1)]
    const base = buildAssistantTurnItems(baseTurns, 1)
    const prepended = buildAssistantTurnItems([answerTurn('a0', 1), ...baseTurns], 1)
    const appended = buildAssistantTurnItems([...baseTurns, userTurn('u2'), answerTurn('a2', 1)], 1)
    for (const [index, row] of base.entries()) {
      for (const retained of [prepended[index + 1]!, appended[index]!]) {
        expect(retained.key).toBe(row.key)
        expect(isTurnItemContentEqual(row.data, retained.data)).toBe(true)
      }
    }
  })

  test('archiving and resuming a turn rebind its actions even when its answer is unchanged', () => {
    const turns = [answerTurn('a1', 1)]
    const active = buildAssistantTurnItems(turns, 1)[0]!.data
    const archived = buildAssistantTurnItems(turns, 1, true)[0]!.data
    expect(archived.readOnly).toBe(true)
    expect(isTurnItemContentEqual(active, archived)).toBe(false)
    expect(isTurnItemContentEqual(archived, active)).toBe(false)
    expect(isTurnItemContentEqual(archived, buildAssistantTurnItems(turns, 1, true)[0]!.data)).toBe(
      true,
    )
  })

  test('content equality detects a changed turn or a stale flip', () => {
    const turn = answerTurn('a', 1)
    const stale: AssistantTurnItemData = { turn, stale: true }
    const fresh: AssistantTurnItemData = { turn, stale: false }
    expect(isTurnItemContentEqual(stale, { turn, stale: true })).toBe(true)
    expect(isTurnItemContentEqual(stale, fresh)).toBe(false)
    expect(isTurnItemContentEqual(stale, { turn: { ...turn }, stale: true })).toBe(false)
  })

  test('keeps turns fresh while an inline sync or refresh is pending', () => {
    const turns = [answerTurn('a1', 2), answerTurn('a2', 2)]
    const items = buildAssistantTurnItems(turns, 3, false, undefined, new Set(['a2']))
    expect(items.map((item) => item.data.stale)).toEqual([true, false])
  })
})
