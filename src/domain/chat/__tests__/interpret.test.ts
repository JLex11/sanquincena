import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, MovementRule } from '../../types'
import { interpretChatMessage } from '../interpret'

function makeState(todayISO = '2026-12-04'): FinancialState {
  const state = createEmptyFinancialState(todayISO)
  state.initialized = true
  return state
}

function rentRule(): MovementRule {
  return {
    id: 'rent',
    title: 'Arriendo',
    kind: 'expense',
    amount: 1_200_000,
    frequency: 'monthly',
    startDateISO: '2026-01-01',
    dayOfMonth: 1,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
  }
}

describe('interpretChatMessage', () => {
  test('creates a prefilled expense from natural language', () => {
    const result = interpretChatMessage('gaste 45 mil en almuerzo', {
      state: makeState(),
      todayISO: '2026-12-04',
    })
    expect(result.parsed.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(1)
    const candidate = result.candidates[0]!
    expect(candidate.intent).toBe('create_movement')
    expect(candidate.label).toBe('Gasto $45.000 · Almuerzo · hoy')
    expect(candidate.draft).toMatchObject({
      kind: 'expense',
      amount: 45000,
      title: 'Almuerzo',
      category: 'Comida',
      frequency: 'once',
      startDateISO: '2026-12-04',
      pocketId: 'operating',
    })
  })

  test('promotes an existing rule to "mark as paid" instead of duplicating it', () => {
    const state = makeState()
    state.rules = [rentRule()]
    const result = interpretChatMessage('pague el arriendo', {
      state,
      todayISO: '2026-12-04',
    })
    const paid = result.candidates[0]
    expect(paid?.intent).toBe('mark_paid')
    if (paid?.intent === 'mark_paid') {
      expect(paid.ruleId).toBe('rent')
      expect(paid.occurrenceDateISO).toBe('2026-12-01')
    }
  })

  test('does not produce executable candidates for queries yet', () => {
    const result = interpretChatMessage('cuanto gaste este mes', {
      state: makeState(),
      todayISO: '2026-12-04',
    })
    expect(result.parsed.intent).toBe('query_movements')
    expect(result.candidates).toEqual([])
  })

  test('offers both scales for an ambiguous bare amount', () => {
    const result = interpretChatMessage('50', {
      state: makeState(),
      todayISO: '2026-12-04',
    })
    expect(result.candidates.map((candidate) => candidate.draft.amount)).toEqual([50000, 50])
    expect(result.candidates.every((candidate) => candidate.draft.ambiguousAmount)).toBe(true)
  })

  test('keeps "cada quincena" out of the income category', () => {
    const result = interpretChatMessage('cada quincena 120 mil de internet', {
      state: makeState(),
      todayISO: '2026-12-04',
    })
    const draft = result.candidates[0]?.draft
    expect(draft?.category).toBe('Servicios')
    expect(draft?.title).toBe('Internet')
    expect(draft?.kind).toBe('expense')
    // "cada quincena" now maps to semimonthly (twice a month, 15 and 30).
    expect(result.candidates.map((candidate) => candidate.draft.frequency)).toEqual(['semimonthly'])
    expect(result.candidates[0]?.draft.semimonthlyDays).toEqual([15, 30])
  })
})
