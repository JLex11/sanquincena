import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import type { ChatIntent } from '../../chat/types'
import type { FinancialState } from '../../types'
import { applySemanticQueryRoute } from '../router'
import {
  CATEGORY_PROTOTYPES,
  CATEGORY_ROUTES,
  QUERY_PROTOTYPES,
  QUERY_ROUTES,
  type SemanticQueryKind,
} from '../routes'

const TODAY = '2026-12-17'

function makeState(): FinancialState {
  const state = createEmptyFinancialState('2026-01-01')
  state.initialized = true
  state.pockets.push({
    id: 'nequi',
    name: 'Nequi',
    balance: 400_000,
    rateEA: 0,
    createdAtISO: '2026-01-01',
  })
  return state
}

describe('semantic router catalog', () => {
  test('keeps route counts, order and derived prototypes in sync', () => {
    expect(QUERY_ROUTES.map((route) => route.kind)).toEqual([
      'breakdown',
      'events',
      'trend',
      'projection',
      'safe_to_spend',
      'balance',
      'debts',
      'receivables',
      'upcoming',
      'briefing',
    ])
    expect(CATEGORY_ROUTES.map((route) => route.category)).toEqual([
      'Comida',
      'Transporte',
      'Vivienda',
      'Servicios',
      'Salud',
      'Ocio',
      'Educacion',
      'Ropa',
      'Mascotas',
      'Familia',
      'Deudas',
      'Ingresos',
      'Ahorro',
      'Variables',
    ])
    const flattenedQueries = QUERY_ROUTES.flatMap((route) =>
      route.texts.map((text) => ({ kind: route.kind, text })),
    )
    const flattenedCategories = CATEGORY_ROUTES.flatMap((route) =>
      route.texts.map((text) => ({ category: route.category, text })),
    )
    expect(QUERY_PROTOTYPES).toEqual(flattenedQueries)
    expect(CATEGORY_PROTOTYPES).toEqual(flattenedCategories)
    expect(QUERY_ROUTES).toHaveLength(10)
    expect(CATEGORY_ROUTES).toHaveLength(14)
    expect(QUERY_PROTOTYPES).toHaveLength(21)
    expect(CATEGORY_PROTOTYPES).toHaveLength(14)
  })

  test('applySemanticQueryRoute preserves representative QuerySpec defaults and intents', () => {
    const state = makeState()
    const rawText = 'muéstrame mis números'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })
    const expected: Record<
      SemanticQueryKind,
      { query: Record<string, unknown>; intent: ChatIntent }
    > = {
      balance: { query: { kind: 'balance' }, intent: 'query_balance' },
      safe_to_spend: { query: { kind: 'safe_to_spend' }, intent: 'query_balance' },
      breakdown: {
        query: { kind: 'breakdown', movementKind: 'expense', grouping: 'category', scope: 'paid' },
        intent: 'query_movements',
      },
      events: {
        query: { kind: 'events', movementKind: 'expense', grouping: 'none', scope: 'paid' },
        intent: 'query_movements',
      },
      trend: {
        query: { kind: 'trend', movementKind: 'expense', grouping: 'month', scope: 'paid' },
        intent: 'query_movements',
      },
      projection: { query: { kind: 'projection' }, intent: 'query_projection' },
      briefing: { query: { kind: 'briefing' }, intent: 'query_projection' },
      debts: { query: { kind: 'debts' }, intent: 'query_debts' },
      receivables: { query: { kind: 'receivables' }, intent: 'query_receivables' },
      upcoming: {
        query: { kind: 'upcoming', movementKind: 'expense', scope: 'registered' },
        intent: 'query_upcoming',
      },
    }
    for (const route of QUERY_ROUTES) {
      const routed = applySemanticQueryRoute(
        base,
        { kind: route.kind, score: 0.88, margin: 0.2 },
        { rawText, state, todayISO: TODAY },
      )
      const expectation = expected[route.kind]
      expect(routed).not.toBeNull()
      expect(routed?.query).toEqual(expectation.query)
      expect(routed?.parsed.query).toEqual(expectation.query)
      expect(routed?.parsed.intent).toBe(expectation.intent)
      expect(routed?.parsed.confidence).toBe(0.88)
      expect(routed?.answer).toBeDefined()
    }
  })

  test('periodPolicy, defaultDirection and movementKind come from the route catalog', () => {
    const state = makeState()
    const periodText = 'muéstrame la semana pasada'
    const periodBase = interpretChatMessage(periodText, { state, todayISO: TODAY })

    const balance = applySemanticQueryRoute(
      periodBase,
      { kind: 'balance', score: 0.88, margin: 0.2 },
      { rawText: periodText, state, todayISO: TODAY },
    )
    expect(balance?.query).toEqual({ kind: 'balance' })

    const breakdown = applySemanticQueryRoute(
      periodBase,
      { kind: 'breakdown', score: 0.88, margin: 0.2 },
      { rawText: periodText, state, todayISO: TODAY },
    )
    expect(breakdown?.query?.period?.id).toBe('last_week')

    const weekText = 'muéstrame esta semana'
    const weekBase = interpretChatMessage(weekText, { state, todayISO: TODAY })

    const upcoming = applySemanticQueryRoute(
      weekBase,
      { kind: 'upcoming', score: 0.88, margin: 0.2 },
      { rawText: weekText, state, todayISO: TODAY },
    )
    expect(upcoming?.query?.period?.id).toBe('this_week')
    expect(upcoming?.query?.period?.endISO).toBe('2026-12-20')

    const briefing = applySemanticQueryRoute(
      weekBase,
      { kind: 'briefing', score: 0.88, margin: 0.2 },
      { rawText: weekText, state, todayISO: TODAY },
    )
    expect(briefing?.query?.period?.id).toBe('this_week')
    expect(briefing?.query?.period?.endISO).toBe('2026-12-17')
    expect(briefing?.query?.movementKind).toBeUndefined()
  })
})
