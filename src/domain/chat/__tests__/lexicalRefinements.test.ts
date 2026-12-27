import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { shouldCloudFallback } from '../../cloudAssistant/chatFallback'
import { appendLedgerEntry } from '../../ledger'
import type { FinancialState } from '../../types'
import { parseAmounts } from '../amounts'
import { interpretChatMessage } from '../interpret'
import { parseFollowUp } from '../query/followUp'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  let state = createEmptyFinancialState(TODAY)
  state.initialized = true
  const operating = state.pockets.find((pocket) => pocket.id === 'operating')
  if (operating) operating.balance = 1_200_000
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-25',
    recordedDateISO: '2026-12-25',
    amount: -38_000,
    pocketDeltas: { operating: -38_000 },
    title: 'Pedido Rappi',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-25',
    recordedDateISO: '2026-12-25',
    amount: -18_000,
    pocketDeltas: { operating: -18_000 },
    title: 'Almuerzo Corral',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-26',
    recordedDateISO: '2026-12-26',
    amount: -45_000,
    pocketDeltas: { operating: -45_000 },
    title: 'Mercado D1',
    category: 'Comida',
  })
  return state
}

describe('P0: false amounts never hijack phrases into movements or transfers', () => {
  test('ignores count/duration small numbers and bare plural lucas slang', () => {
    expect(parseAmounts('tengo dos tarjetas')).toEqual([])
    expect(parseAmounts('mis dos cuentas')).toEqual([])
    expect(parseAmounts('dame tres opciones para ahorrar')).toEqual([])
    expect(parseAmounts('me faltan 5 dias para la quincena')).toEqual([])
    expect(parseAmounts('hola como vas con mis lucas')).toEqual([])
  })

  test('preserves valid amounts, slang with numbers, and unit multiplication', () => {
    expect(parseAmounts('40 lucas en uber ayer').map((item) => item.value)).toEqual([40_000])
    expect(parseAmounts('2 cafes de 6 mil').map((item) => item.value)).toEqual([12_000])
    expect(parseAmounts('compre un almuerzo en 25k').map((item) => item.value)).toEqual([25_000])
  })

  test('routes hijacked-before phrases cleanly to cloud fallback', () => {
    const state = makeState()
    for (const phrase of [
      'tengo dos tarjetas',
      'dame tres opciones para ahorrar',
      'mis dos cuentas',
      'me faltan 5 días para la quincena',
      'hola cómo vas con mis lucas',
    ]) {
      const result = interpretChatMessage(phrase, { state, todayISO: TODAY })
      expect(result.parsed.handoff).toBeUndefined()
      expect(shouldCloudFallback(result)).toBe(true)
    }
  })
})

describe('P0: merchant queries filter by search instead of whole parent category', () => {
  test('Rappi and Corral on antier return exact merchant totals', () => {
    const state = makeState()

    const rappi = interpretChatMessage('dime cuánto gasté en Rappi antier', {
      state,
      todayISO: TODAY,
    })
    expect(rappi.query?.search).toBe('rappi')
    expect(rappi.query?.category).toBeUndefined()
    expect(rappi.answer?.kind).toBe('metric')
    if (rappi.answer?.kind === 'metric') {
      expect(rappi.answer.amount).toBe(38_000)
    }

    const corral = interpretChatMessage('cuánto me costó el almuerzo en Corral antier', {
      state,
      todayISO: TODAY,
    })
    expect(corral.query?.search).toBe('corral')
    expect(corral.query?.category).toBeUndefined()
    expect(corral.answer?.kind).toBe('metric')
    if (corral.answer?.kind === 'metric') {
      expect(corral.answer.amount).toBe(18_000)
    }
  })

  test('keeps category inference for merchant expense registrations', () => {
    const state = makeState()
    const created = interpretChatMessage('gasté 30 mil en rappi', { state, todayISO: TODAY })
    expect(created.candidates[0]?.draft.amount).toBe(30_000)
    expect(created.candidates[0]?.draft.category).toBe('Comida')
  })
})

describe('P1: empty-state clarifies do not trigger wasteful Gemini calls', () => {
  test('skips cloud fallback on Sin deudas, Sin cobros pendientes, and Sin movimientos', () => {
    const state = makeState()
    for (const phrase of [
      'cuánto debo en total',
      'quién me debe plata',
      'cuánto gasté en Uber esta semana',
    ]) {
      const result = interpretChatMessage(phrase, { state, todayISO: TODAY })
      expect(result.answer?.kind).toBe('clarify')
      expect(shouldCloudFallback(result)).toBe(false)
    }
  })

  test('keeps cloud fallback on genuine ambiguity clarifies', () => {
    const state = makeState()
    const result = interpretChatMessage('actualmente cuál es mi débito', {
      state,
      todayISO: TODAY,
    })
    expect(result.answer?.kind).toBe('clarify')
    expect(shouldCloudFallback(result)).toBe(true)
  })
})

describe('P2: natural Colombian phrasing and conversational/help guards', () => {
  test('recognizes compound past, upcoming payments, and natural breakdown', () => {
    const state = makeState()

    const netflix = interpretChatMessage('cuánto he gastado en Netflix este mes', {
      state,
      todayISO: TODAY,
    })
    expect(netflix.query?.kind).toBe('movements')
    expect(netflix.query?.movementKind).toBe('expense')
    expect(netflix.query?.search).toBe('netflix')

    const upcoming = interpretChatMessage('qué me toca pagar pronto', {
      state,
      todayISO: TODAY,
    })
    expect(upcoming.parsed.intent).toBe('query_upcoming')
    expect(upcoming.query?.kind).toBe('upcoming')

    const breakdown = interpretChatMessage('en qué se me está yendo la plata', {
      state,
      todayISO: TODAY,
    })
    expect(breakdown.query?.kind).toBe('breakdown')

    const lent = interpretChatMessage('cuanto presté este mes?', {
      state,
      todayISO: TODAY,
    })
    expect(lent.parsed.intent).toBe('query_receivables')
    expect(lent.query?.kind).toBe('receivables')

    const squander = interpretChatMessage('cuanto derroche esta semana?', {
      state,
      todayISO: TODAY,
    })
    expect(squander.query?.kind).toBe('movements')
    expect(squander.query?.movementKind).toBe('expense')
    expect(squander.query?.period?.id).toBe('this_week')
    expect(squander.query?.search).toBeUndefined()
  })

  test('follow-up clears stale search when switching to a category or merchant', () => {
    const state = makeState()
    const baseQuery = {
      kind: 'movements' as const,
      movementKind: 'expense' as const,
      search: 'derroche',
      period: {
        id: 'this_week' as const,
        startISO: '2026-12-21',
        endISO: TODAY,
        label: 'Esta semana',
        direction: 'current' as const,
      },
    }

    const housePatch = parseFollowUp('gastos de casa?', baseQuery, TODAY, state.pockets)
    expect(housePatch).not.toBeNull()
    expect(housePatch?.category).toBe('Vivienda')
    expect('search' in (housePatch ?? {})).toBe(true)
    expect(housePatch?.search).toBeUndefined()

    const rappiPatch = parseFollowUp(
      'y en rappi?',
      { ...baseQuery, category: 'Comida', search: undefined },
      TODAY,
      state.pockets,
    )
    expect(rappiPatch?.search).toBe('rappi')
    expect('category' in (rappiPatch ?? {})).toBe(true)
    expect(rappiPatch?.category).toBeUndefined()

    const incomePatch = parseFollowUp('y los ingresos?', baseQuery, TODAY, state.pockets)
    expect(incomePatch?.movementKind).toBe('income')
    expect('search' in (incomePatch ?? {})).toBe(true)
    expect(incomePatch?.search).toBeUndefined()

    const allPatch = parseFollowUp('todos los gastos', baseQuery, TODAY, state.pockets)
    expect('search' in (allPatch ?? {})).toBe(true)
    expect(allPatch?.search).toBeUndefined()
  })

  test('classifies greetings, thanks, and help questions as unknown', () => {
    const state = makeState()
    for (const phrase of [
      'hola',
      'hola buenos días',
      'gracias',
      'ayuda',
      'cómo registro una deuda',
    ]) {
      const result = interpretChatMessage(phrase, { state, todayISO: TODAY })
      expect(result.parsed.intent).toBe('unknown')
      expect(shouldCloudFallback(result)).toBe(true)
    }
  })
})
