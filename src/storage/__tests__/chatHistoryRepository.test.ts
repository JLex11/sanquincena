import { describe, expect, test } from 'bun:test'
import type { QuerySpec } from '../../domain/chat/query/types'
import type {
  ChatStoredConversation,
  ChatStoredTurn,
  MovementCardModel,
} from '../../domain/chat/session'
import {
  CHAT_HISTORY_KEY,
  emptyChatHistoryDocument,
  loadChatHistoryDocument,
  saveChatHistoryDocument,
} from '../chatHistoryRepository'
import { createMemoryStore } from '../kv'

const STARTED = '2026-12-01T10:00:00.000Z'

test('restores daily questions across restarts and recovers legacy phrasing', () => {
  const store = createMemoryStore()
  const active = conversation('daily', STARTED, [
    {
      id: 'a',
      kind: 'answer',
      queryText: '¿Cuánto puedo gastar ahora?',
      query: { kind: 'safe_to_spend' },
    },
    {
      id: 'b',
      kind: 'answer',
      queryText: 'Disponible',
      query: { kind: 'safe_to_spend', dailySpending: true },
    },
    { id: 'c', kind: 'answer', queryText: 'Saldo disponible', query: { kind: 'safe_to_spend' } },
  ])
  saveChatHistoryDocument(store, { ...emptyChatHistoryDocument(), active })
  const loaded = loadChatHistoryDocument(store)
  expect(loaded.active?.turns).toEqual(
    active.turns.map((turn, index) =>
      index === 0 ? { ...turn, query: { kind: 'safe_to_spend', dailySpending: true } } : turn,
    ),
  )
})

function userTurn(id: string, text: string): ChatStoredTurn {
  return { id, kind: 'user', text }
}

function conversation(
  id: string,
  updatedAtISO: string,
  turns: ChatStoredTurn[] = [userTurn(`${id}-1`, 'Gasté 45.000 en almuerzo')],
): ChatStoredConversation {
  return {
    id,
    title: 'Gasté 45.000 en almuerzo',
    startedAtISO: STARTED,
    updatedAtISO,
    turns,
  }
}

const MOVEMENT: MovementCardModel = {
  amountLabel: '$ 45.000',
  amountTone: 'neutral',
  title: 'Almuerzo',
  titleMuted: false,
  metaParts: [
    { text: 'Operativa', muted: false, assumed: false },
    { text: 'Comida', muted: false },
    { text: 'hoy', muted: true, assumed: true },
  ],
  kindAssumed: false,
}

describe('chatHistoryRepository', () => {
  test('restores ordered compound questions without inferring a daily limit from sibling text', () => {
    const store = createMemoryStore()
    const queries: QuerySpec[] = [
      { kind: 'safe_to_spend', dailySpending: true },
      { kind: 'safe_to_spend' },
      { kind: 'movements', measure: 'average_daily' },
      { kind: 'affordability', whatIfAmount: 2_500_000 },
    ]
    const active = conversation('compound', STARTED, [
      {
        id: 'a',
        kind: 'answer',
        queryText:
          '¿Cuánto puedo gastar ahora? ¿Y en el ciclo? ¿Mi promedio? ¿Y una compra de 2.500.000?',
        query: { kind: 'compound', queries },
      },
      {
        id: 'b',
        kind: 'answer',
        queryText: '¿Saldo y deudas?',
        query: { kind: 'compound', queries: [{ kind: 'balance' }, { kind: 'debts' }] },
      },
      {
        id: 'c',
        kind: 'answer',
        queryText: 'Varias preguntas',
        query: { kind: 'compound', overflow: true },
      },
    ])
    saveChatHistoryDocument(store, { ...emptyChatHistoryDocument(), active })
    expect(loadChatHistoryDocument(store).active?.turns).toEqual(active.turns)
  })

  test('drops period dates that are not real calendar dates (e.g. 2026-02-31)', () => {
    const store = createMemoryStore()
    const raw = {
      schemaVersion: 1,
      active: {
        id: 'bad-date',
        title: 'Fecha inválida',
        startedAtISO: STARTED,
        updatedAtISO: STARTED,
        turns: [
          {
            id: 't1',
            kind: 'answer',
            queryText: 'Gastos',
            query: {
              kind: 'movements',
              period: {
                id: 'custom',
                startISO: '2026-02-31',
                endISO: '2026-03-01',
                label: 'Inválido',
                direction: 'past',
              },
            },
          },
        ],
      },
      archived: [],
    }
    store.set(CHAT_HISTORY_KEY, JSON.stringify(raw))
    const loaded = loadChatHistoryDocument(store)
    expect(loaded.active?.turns).toEqual([
      { id: 't1', kind: 'answer', queryText: 'Gastos', query: { kind: 'movements' } },
    ])
  })

  test('drops the entire compound if the list or any child is invalid, retaining surrounding turns', () => {
    const store = createMemoryStore()
    const valid = { kind: 'balance' }
    const malformed = [
      undefined,
      null,
      {},
      [],
      [valid],
      Array(5).fill(valid),
      [valid, null, valid],
      [valid, { kind: 'unknown' }, valid],
      [valid, { kind: 'what_if', whatIfAmount: 500 }],
      [valid, { kind: 'tool', topic: 'unknown', toolText: 'abc' }],
      [valid, { kind: 'compound', queries: [valid, valid] }],
      [valid, { kind: 'balance', queries: [valid, valid] }],
    ].map((queries, index) => ({
      id: String(index),
      kind: 'answer',
      queryText: 'Consulta',
      query: { kind: 'compound', queries },
    }))
    const active = conversation('compound', STARTED, [
      userTurn('before', 'Hola'),
      userTurn('after', 'Fin'),
    ])
    const turns = [
      active.turns[0],
      ...malformed,
      {
        id: 'bad',
        kind: 'answer',
        queryText: 'Consulta',
        query: { kind: 'compound', overflow: true, queries: [valid, valid] },
      },
      active.turns[1],
    ]
    store.set(
      CHAT_HISTORY_KEY,
      JSON.stringify({ ...emptyChatHistoryDocument(), active: { ...active, turns } }),
    )
    expect(loadChatHistoryDocument(store).active?.turns).toEqual(active.turns)
  })

  test('round-trips financial insights, derived measures and explicit comparison targets', () => {
    const store = createMemoryStore()
    const queries: QuerySpec[] = [
      { kind: 'affordability', whatIfAmount: 2_500_000 },
      { kind: 'affordability' },
      { kind: 'net_worth' },
      { kind: 'rate_comparison' },
      { kind: 'income_split' },
      { kind: 'movements', measure: 'average_daily' },
      { kind: 'movements', measure: 'largest_expense' },
      { kind: 'movements', measure: 'savings' },
      {
        kind: 'movements',
        explicitNet: true,
        comparePeriod: {
          id: 'custom',
          startISO: '2026-10-01',
          endISO: '2026-10-31',
          label: 'Octubre',
          direction: 'past',
        },
      },
    ]
    const turns = queries.map<ChatStoredTurn>((query, index) => ({
      id: String(index),
      kind: 'answer',
      queryText: 'Consulta',
      query,
    }))
    const active = conversation('insights', STARTED, turns)
    saveChatHistoryDocument(store, { ...emptyChatHistoryDocument(), active })
    expect(loadChatHistoryDocument(store).active?.turns).toEqual(turns)
  })

  test('ignores malformed optional fields and rejects inherited query names', () => {
    const store = createMemoryStore()
    const active = conversation('invalid', STARTED)
    const queries = [
      { kind: 'affordability', whatIfAmount: -1 },
      { kind: 'movements', measure: ['savings'], explicitNet: 'true', comparePeriod: {} },
      { kind: 'constructor' },
    ]
    const turns = queries.map((query, id) => ({
      id: String(id),
      kind: 'answer',
      queryText: 'Consulta',
      query,
    }))
    store.set(
      CHAT_HISTORY_KEY,
      JSON.stringify({ ...emptyChatHistoryDocument(), active: { ...active, turns } }),
    )
    expect(loadChatHistoryDocument(store).active?.turns).toEqual([
      { ...turns[0], query: { kind: 'affordability' } },
      { ...turns[1], query: { kind: 'movements' } },
    ])
  })

  test('restores tool input and selection, dropping unknown tools and missing input', () => {
    const store = createMemoryStore()
    const text = 'Cambia la meta Viaje a 3 millones'
    const answer: ChatStoredTurn = {
      id: 'a',
      kind: 'answer',
      queryText: text,
      query: { kind: 'tool', topic: 'goal_edit', toolText: text, selectionId: 'viaje' },
    }
    const active = conversation('tool', STARTED, [userTurn('u', text), answer])
    const doc = { ...emptyChatHistoryDocument(), active }
    saveChatHistoryDocument(store, doc)
    expect(loadChatHistoryDocument(store)).toEqual(doc)
    const turns = [
      ...active.turns,
      { ...answer, id: 'b', query: { ...answer.query, topic: 'unknown' } },
      { ...answer, id: 'c', query: { ...answer.query, toolText: null } },
    ]
    store.set(CHAT_HISTORY_KEY, JSON.stringify({ ...doc, active: { ...active, turns } }))
    expect(loadChatHistoryDocument(store)).toEqual(doc)
  })

  test('restores vehicle costs, named goals and custom pockets, ignoring malformed view selectors', () => {
    const store = createMemoryStore()
    const turns: ChatStoredTurn[] = [
      {
        id: 'a',
        kind: 'answer',
        queryText: '¿Y el SOAT?',
        query: { kind: 'vehicle', vehicleExpense: 'soat', vehicleView: 'remaining' },
      },
      {
        id: 'b',
        kind: 'answer',
        queryText: '¿Y mi viaje?',
        query: { kind: 'goals', goalView: 'pace', category: 'Viaje', pocketId: 'goal-42' },
      },
    ]
    const doc = { ...emptyChatHistoryDocument(), active: conversation('a', STARTED, turns) }
    saveChatHistoryDocument(store, doc)
    expect(loadChatHistoryDocument(store)).toEqual(doc)
    store.set(
      CHAT_HISTORY_KEY,
      JSON.stringify({
        ...doc,
        active: {
          ...doc.active,
          turns: [
            {
              id: 'c',
              kind: 'answer',
              queryText: 'Moto',
              query: {
                kind: 'vehicle',
                vehicleView: 'invalid',
                vehicleExpense: 123,
                goalView: 'pace',
              },
            },
          ],
        },
      }),
    )
    expect(loadChatHistoryDocument(store).active?.turns).toEqual([
      { id: 'c', kind: 'answer', queryText: 'Moto', query: { kind: 'vehicle' } },
    ])
  })
  test('loads an empty doc when the key is absent', () => {
    expect(loadChatHistoryDocument(createMemoryStore())).toEqual(emptyChatHistoryDocument())
  })

  test('round-trips the active conversation and every turn kind', () => {
    const store = createMemoryStore()
    const turns: ChatStoredTurn[] = [
      userTurn('t1', 'Gasté 45.000 en almuerzo'),
      {
        id: 't2',
        kind: 'answer',
        query: {
          kind: 'movements',
          period: {
            id: 'this_month',
            startISO: '2026-12-01',
            endISO: '2026-12-31',
            label: 'Diciembre',
            direction: 'current',
          },
          scope: 'paid',
        },
        queryText: '¿cuánto gasté?',
        reference: 'recall',
      },
      {
        id: 't3',
        kind: 'receipt',
        receipt: {
          summary: 'Registrado · Almuerzo',
          movementVersion: '[["r1"]]',
          undo: { kind: 'delete_rule', ruleId: 'r1' },
          ruleId: 'r1',
          markPaid: { ruleId: 'r1', occurrenceKey: 'r1:2026-12-01' },
        },
        label: 'Almuerzo',
        undone: false,
        historical: true,
        movement: MOVEMENT,
      },
      {
        id: 't4',
        kind: 'note',
        tone: 'warning',
        title: 'Falta un dato',
        body: 'Ajusta el texto.',
      },
      { id: 't5', kind: 'receipts', itemIds: ['a', 'b'] },
      {
        id: 't6',
        kind: 'receipt',
        receipt: {
          summary: 'Pagado',
          undo: { kind: 'unpay_occurrence', occurrenceKey: 'r1:2026-12-01' },
          operation: { title: 'Almuerzo', label: 'Pagado', amount: 45000, detail: '1 dic' },
          undoneDetail: 'También se revirtió el pago vinculado.',
        },
        label: 'Almuerzo',
        undone: true,
      },
    ]
    const doc = {
      schemaVersion: 1 as const,
      active: conversation('c1', '2026-12-02T10:00:00.000Z', turns),
      archived: [conversation('c0', '2026-12-01T09:00:00.000Z')],
    }

    saveChatHistoryDocument(store, doc)
    expect(loadChatHistoryDocument(store)).toEqual(doc)
  })

  test('keeps legacy receipts and ignores invalid optional snapshots', () => {
    const receipt = { summary: 'Registrado', undo: { kind: 'delete_rule' as const, ruleId: 'r1' } }
    const legacy: ChatStoredTurn = {
      id: 'old',
      kind: 'receipt',
      receipt,
      label: 'Almuerzo',
      undone: false,
      movement: { ...MOVEMENT, metaParts: [{ text: 'hoy', muted: true }] },
    }
    const active = conversation('c', STARTED, [legacy])
    const store = createMemoryStore({
      [CHAT_HISTORY_KEY]: JSON.stringify({
        schemaVersion: 1,
        active: {
          ...active,
          turns: [
            {
              ...legacy,
              receipt: {
                ...receipt,
                operation: { amount: '45000', title: 'Almuerzo', label: 'Pagado' },
                undoneDetail: null,
              },
            },
          ],
        },
        archived: [],
      }),
    })
    expect(loadChatHistoryDocument(store).active?.turns).toEqual([legacy])
  })

  test('starts empty when the doc is corrupt or uses another schema', () => {
    const corrupt = createMemoryStore({ [CHAT_HISTORY_KEY]: '{not json' })
    expect(loadChatHistoryDocument(corrupt)).toEqual(emptyChatHistoryDocument())

    const future = createMemoryStore({
      [CHAT_HISTORY_KEY]: JSON.stringify({ schemaVersion: 99, active: null, archived: [] }),
    })
    expect(loadChatHistoryDocument(future)).toEqual(emptyChatHistoryDocument())
  })

  test('drops malformed turns but keeps the valid ones', () => {
    const store = createMemoryStore({
      [CHAT_HISTORY_KEY]: JSON.stringify({
        schemaVersion: 1,
        active: {
          id: 'c1',
          title: '',
          startedAtISO: STARTED,
          updatedAtISO: STARTED,
          turns: [
            userTurn('ok', 'Hola'),
            { id: '', kind: 'user', text: 'Sin id' },
            { id: 'bad-answer', kind: 'answer', query: { kind: 'nope' }, queryText: 'x' },
            {
              id: 'bad-receipt',
              kind: 'receipt',
              receipt: { summary: 'x', undo: { kind: 'desconocido' } },
              label: 'x',
              undone: false,
            },
            { id: 'bad-receipts', kind: 'receipts', itemIds: [] },
          ],
        },
        archived: [],
      }),
    })

    const doc = loadChatHistoryDocument(store)
    expect(doc.active?.turns).toEqual([userTurn('ok', 'Hola')])
    expect(doc.active?.title).toBe('Hola')
  })

  test('caps the archive and keeps only the last turns of a conversation', () => {
    const store = createMemoryStore()
    const archived = Array.from({ length: 25 }, (_, index) =>
      conversation(`c${index}`, new Date(Date.UTC(2026, 11, 1, 0, index)).toISOString()),
    )
    const manyTurns = Array.from({ length: 35 }, (_, index) =>
      userTurn(`t${index}`, `Mensaje ${index}`),
    )

    saveChatHistoryDocument(store, {
      schemaVersion: 1,
      active: conversation('active', '2026-12-06T10:00:00.000Z', manyTurns),
      archived,
    })

    const doc = loadChatHistoryDocument(store)
    expect(doc.archived).toHaveLength(20)
    expect(doc.active?.turns).toHaveLength(30)
    expect(doc.active?.turns[0]).toEqual(userTurn('t5', 'Mensaje 5'))
    expect(doc.active?.title).toBe('Gasté 45.000 en almuerzo')
  })

  test('does not repeat the active conversation in the archive', () => {
    const store = createMemoryStore()
    saveChatHistoryDocument(store, {
      schemaVersion: 1,
      active: conversation('same', '2026-12-06T10:00:00.000Z'),
      archived: [
        conversation('same', '2026-12-05T10:00:00.000Z'),
        conversation('other', '2026-12-04T10:00:00.000Z'),
      ],
    })

    const doc = loadChatHistoryDocument(store)
    expect(doc.archived.map((item) => item.id)).toEqual(['other'])
  })

  test('derives a title when the stored one is blank', () => {
    const store = createMemoryStore()
    const blank: ChatStoredConversation = {
      ...conversation('c1', '2026-12-06T10:00:00.000Z'),
      title: '   ',
    }
    saveChatHistoryDocument(store, {
      schemaVersion: 1,
      active: blank,
      archived: [],
    })

    expect(loadChatHistoryDocument(store).active?.title).toBe('Gasté 45.000 en almuerzo')
  })

  test('preserves reverse_transfer receipts with custom pockets', () => {
    const store = createMemoryStore()
    const turn: ChatStoredTurn = {
      id: 't-tr',
      kind: 'receipt',
      label: 'Transferencia',
      undone: false,
      receipt: {
        summary: 'Transferidos $50.000',
        undo: {
          kind: 'reverse_transfer',
          from: 'operating',
          to: 'pocket-1',
          amount: 50_000,
        },
      },
    }
    const active = conversation('custom-pocket', STARTED, [turn])
    saveChatHistoryDocument(store, { ...emptyChatHistoryDocument(), active })
    const loaded = loadChatHistoryDocument(store).active?.turns[0]
    expect(loaded?.kind === 'receipt' ? loaded.receipt.undo : undefined).toEqual({
      kind: 'reverse_transfer',
      from: 'operating',
      to: 'pocket-1',
      amount: 50_000,
    })
  })
})
