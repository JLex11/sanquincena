import { describe, expect, test } from 'bun:test'
import { classifyIntent } from '../intent'
import type { ParsedEntities } from '../types'

function entities(overrides: Partial<ParsedEntities> = {}): ParsedEntities {
  return {
    amounts: [],
    dates: [],
    frequencies: [],
    pockets: [],
    categories: [],
    contentTokens: [],
    ...overrides,
  }
}

const amount = { start: 0, end: 2, value: 45000, raw: '45', ambiguous: false }
const expenseKind = { start: 0, end: 6, kind: 'expense' as const }

describe('classifyIntent', () => {
  test('creates a movement when there is a kind and an amount', () => {
    const decision = classifyIntent(
      'gaste 45 mil en almuerzo',
      entities({
        amounts: [amount],
        kind: expenseKind,
      }),
    )
    expect(decision.intent).toBe('create_movement')
    expect(decision.reason).toBe('explicit_kind_and_amount')
    expect(decision.confidence).toBeGreaterThanOrEqual(0.9)
  })

  test('does not treat "este mes" as a query when a movement is explicit', () => {
    const decision = classifyIntent(
      'gaste 45 mil este mes',
      entities({
        amounts: [amount],
        kind: expenseKind,
        contentTokens: ['gaste', 'este', 'mes'],
      }),
    )
    expect(decision.intent).toBe('create_movement')
  })

  test('classifies interrogative sentences as queries', () => {
    expect(classifyIntent('cuanto gaste este mes', entities()).intent).toBe('query_movements')
    expect(classifyIntent('cuanto tengo', entities()).intent).toBe('query_balance')
    expect(classifyIntent('como voy a fin de mes', entities()).intent).toBe('query_projection')
    expect(classifyIntent('cuanto debo', entities()).intent).toBe('query_debts')
    expect(classifyIntent('quien me debe', entities()).intent).toBe('query_receivables')
    expect(classifyIntent('que pagos vienen', entities()).intent).toBe('query_upcoming')
  })

  test('recognizes transfers before creating an expense', () => {
    const decision = classifyIntent(
      'pase 200 mil a la remunerada',
      entities({
        amounts: [{ ...amount, value: 200000 }],
      }),
    )
    expect(decision.intent).toBe('transfer_pockets')
    expect(classifyIntent('transferencia 200 mil', entities({ amounts: [amount] })).intent).toBe(
      'transfer_pockets',
    )
  })

  test('falls back to a draft when only content is present', () => {
    const decision = classifyIntent('arriendo', entities({ contentTokens: ['arriendo'] }))
    expect(decision.intent).toBe('create_movement')
    expect(decision.reason).toBe('content_only')
  })

  test('returns unknown for empty input', () => {
    expect(classifyIntent('   ', entities()).intent).toBe('unknown')
    expect(classifyIntent('   ', entities()).confidence).toBe(0)
  })
})

describe('classifyIntent · yields', () => {
  test('classifies yield questions as movement queries', () => {
    expect(classifyIntent('cuanto rendi', entities()).intent).toBe('query_movements')
    expect(classifyIntent('cuanto he rendido', entities()).intent).toBe('query_movements')
    expect(classifyIntent('intereses ganados', entities()).intent).toBe('query_movements')
    expect(classifyIntent('rendimiento', entities()).intent).toBe('query_movements')
  })

  test('a bare yield noun is a query, never a movement draft', () => {
    const decision = classifyIntent('rendimientos', entities())
    expect(decision.intent).toBe('query_movements')
    expect(decision.reason).toBe('bare_query')
    expect(decision.intent).not.toBe('create_movement')
  })
})
