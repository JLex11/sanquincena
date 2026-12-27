import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../../chat/interpret'
import { appendLedgerEntry } from '../../ledger'
import type { FinancialState } from '../../types'
import {
  applyCloudChatFallback,
  isEmptyStateClarify,
  sanitizeCloudSearch,
  shouldCloudFallback,
  shouldCloudPrefetch,
} from '../chatFallback'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  let state = createEmptyFinancialState(TODAY)
  state.initialized = true
  const operating = state.pockets.find((p) => p.id === 'operating')
  if (operating) operating.balance = 450_000
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-25',
    recordedDateISO: '2026-12-25',
    amount: -38_000,
    pocketDeltas: { operating: -38_000 },
    title: 'Rappi Almuerzo',
    category: 'Comida',
  })
  return state
}

describe('shouldCloudFallback', () => {
  test('triggers on unknown, missing-slot, and ambiguous clarify results', () => {
    const state = makeState()
    const unknownBase = interpretChatMessage('???', {
      state,
      todayISO: TODAY,
    })
    expect(unknownBase.parsed.intent).toBe('unknown')
    expect(shouldCloudFallback(unknownBase)).toBe(true)

    const missingBase = interpretChatMessage('hola buenos días', {
      state,
      todayISO: TODAY,
    })
    expect(shouldCloudFallback(missingBase)).toBe(true)

    const clarifyBase = interpretChatMessage('actualmente cuál es mi débito', {
      state,
      todayISO: TODAY,
    })
    expect(clarifyBase.answer?.kind).toBe('clarify')
    expect(shouldCloudFallback(clarifyBase)).toBe(true)

    const emptyDebts = interpretChatMessage('cuánto debo en total', {
      state,
      todayISO: TODAY,
    })
    expect(emptyDebts.answer?.kind).toBe('clarify')
    expect(shouldCloudFallback(emptyDebts)).toBe(false)
  })

  test('skips when lexical engine produced an executable draft', () => {
    const state = makeState()
    const base = interpretChatMessage('gaste 25 mil en almuerzo', {
      state,
      todayISO: TODAY,
    })
    expect(shouldCloudFallback(base)).toBe(false)
  })
})

describe('shouldCloudPrefetch', () => {
  test('skips short typing prefixes and confident or empty-state lexical results', () => {
    const state = makeState()
    const shortText = 'ho'
    expect(
      shouldCloudPrefetch(shortText, interpretChatMessage(shortText, { state, todayISO: TODAY })),
    ).toBe(false)

    const confidentText = 'gaste 25 mil en almuerzo'
    expect(
      shouldCloudPrefetch(
        confidentText,
        interpretChatMessage(confidentText, { state, todayISO: TODAY }),
      ),
    ).toBe(false)

    const emptyDebts = 'cuánto debo en total'
    expect(
      shouldCloudPrefetch(emptyDebts, interpretChatMessage(emptyDebts, { state, todayISO: TODAY })),
    ).toBe(false)
  })

  test('triggers on paused multi-word ambiguous or unknown phrases', () => {
    const state = makeState()
    const ambiguous = 'actualmente cuál es mi débito'
    expect(
      shouldCloudPrefetch(ambiguous, interpretChatMessage(ambiguous, { state, todayISO: TODAY })),
    ).toBe(true)

    const greeting = 'hola buenos días'
    expect(
      shouldCloudPrefetch(greeting, interpretChatMessage(greeting, { state, todayISO: TODAY })),
    ).toBe(true)
  })
})

describe('applyCloudChatFallback', () => {
  test('answers merchant + antier query using local deterministic engine', () => {
    const state = makeState()
    const rawText = 'dime cuánto gasté en Rappi antier'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'Rappi',
          startISO: '2026-12-25',
          endISO: '2026-12-25',
          periodLabel: 'Antier',
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed).not.toBeNull()
    expect(routed?.answer?.kind).toBe('metric')
    if (routed?.answer?.kind === 'metric') {
      expect(routed.answer.amount).toBe(38_000)
      expect(routed.answer.title).toBe('Gastos · Rappi')
    }
  })

  test('maps clarify output with clickable query patches', () => {
    const state = makeState()
    const rawText = 'actualmente cuál es mi débito'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'clarify',
        title: '¿Saldo o deudas?',
        body: 'Indica qué quieres consultar.',
        suggestions: [
          { label: 'Saldo operativa', query: { queryKind: 'balance', pocket: 'operativa' } },
          { label: 'Mis deudas', query: { queryKind: 'debts' } },
        ],
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed?.answer?.kind).toBe('clarify')
    if (routed?.answer?.kind === 'clarify') {
      expect(routed.answer.suggestions.length).toBe(2)
      expect(routed.answer.suggestions[0]?.patch.kind).toBe('balance')
      expect(routed.answer.suggestions[0]?.patch.pocketId).toBe('operating')
      expect(routed.answer.suggestions[1]?.patch.kind).toBe('debts')
    }
  })

  test('rejects hallucinated amounts not present in user raw text', () => {
    const state = makeState()
    const rawText = 'anota un almuerzo hoy'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'action',
        action: {
          intent: 'create_movement',
          movementKind: 'expense',
          title: 'Almuerzo',
          amount: 25_000,
          category: 'Comida',
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed).toBeNull()
  })

  test('builds an editable movement candidate when amount is explicitly written', () => {
    const state = makeState()
    const rawText = 'anota 25 mil de almuerzo hoy'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'action',
        action: {
          intent: 'create_movement',
          movementKind: 'expense',
          title: 'Almuerzo',
          amount: 25_000,
          category: 'Comida',
          dateISO: TODAY,
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed?.candidates.length).toBe(1)
    expect(routed?.candidates[0]?.draft.amount).toBe(25_000)
  })

  test('recovers explicit period from rawText when Gemini omits periodPreset', () => {
    const state = makeState()
    const rawText = 'cuanto derroche esta semana?'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed?.query?.period?.id).toBe('this_week')
  })

  test('sanitizes dirty search terms and drops redundant category when search is present', () => {
    const state = makeState()
    const rawText = 'cuanto gaste en Rappi antier'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const cleaned = applyCloudChatFallback(
      {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'en el Rappi',
          category: 'Comida',
          startISO: '2026-12-25',
          endISO: '2026-12-25',
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )
    expect(cleaned?.query?.search).toBe('Rappi')
    expect(cleaned?.query?.category).toBeUndefined()

    const droppedVerb = applyCloudChatFallback(
      {
        kind: 'query',
        query: {
          queryKind: 'movements',
          movementKind: 'expense',
          search: 'derroche',
        },
      },
      base,
      { rawText: 'cuanto derroche esta semana?', state, todayISO: TODAY },
    )
    expect(droppedVerb?.query?.search).toBeUndefined()
  })

  test('accepts abbreviated Colombian amounts while keeping ambiguousAmount true', () => {
    const state = makeState()
    const rawText = 'pague 25 en Rappi hoy'
    const base = interpretChatMessage(rawText, { state, todayISO: TODAY })

    const routed = applyCloudChatFallback(
      {
        kind: 'action',
        action: {
          intent: 'create_movement',
          movementKind: 'expense',
          title: 'Rappi',
          amount: 25_000,
          category: 'Comida',
          dateISO: TODAY,
        },
      },
      base,
      { rawText, state, todayISO: TODAY },
    )

    expect(routed?.candidates.length).toBe(1)
    expect(routed?.candidates[0]?.draft.amount).toBe(25_000)
    expect(routed?.candidates[0]?.draft.ambiguousAmount).toBe(true)
  })

  test('isEmptyStateClarify distinguishes empty-state answers from ambiguity (Bug 5)', () => {
    expect(
      isEmptyStateClarify({
        kind: 'clarify',
        title: 'Sin movimientos',
        body: 'No hay gastos pagados.',
        suggestions: [],
      }),
    ).toBe(true)
    expect(
      isEmptyStateClarify({
        kind: 'clarify',
        title: '¿Gastos o ingresos?',
        body: 'Elige una opción.',
        suggestions: [],
      }),
    ).toBe(false)
  })

  test('sanitizeCloudSearch rejects standalone articles/prepositions but keeps valid 2-char brands (Bug 7)', () => {
    for (const stopword of ['el', 'la', 'los', 'las', 'de', 'en', 'para', 'con', 'mi', 'que']) {
      expect(sanitizeCloudSearch(stopword)).toBeUndefined()
    }
    expect(sanitizeCloudSearch('d1')).toBe('d1')
    expect(sanitizeCloudSearch('nu')).toBe('nu')
  })
})
