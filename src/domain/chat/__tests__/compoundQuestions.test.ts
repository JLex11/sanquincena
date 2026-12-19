import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../backup'
import { projectCashFlow } from '../../projection'
import { interpretChatMessage } from '../interpret'
import { buildBoundAnswer } from '../query/engine'
import type { QuerySpec } from '../query/types'

const todayISO = '2026-12-19'
const state = createEmptyFinancialState(todayISO)
const ask = (input: string, queryHistory: QuerySpec[] = []) =>
  interpretChatMessage(input, { todayISO, state, lastQuery: queryHistory[0], queryHistory })

describe('deterministic compound questions', () => {
  for (const [input, kinds] of [
    ['cuánto tengo y cuánto puedo gastar', ['balance', 'safe_to_spend']],
    ['dime mi saldo y mis próximos pagos', ['balance', 'upcoming']],
    ['mi saldo y cuánto me queda para gastar hoy', ['balance', 'safe_to_spend']],
    [
      '¿Cómo estoy de plata este mes y cuánto puedo gastar sin descuadrarme?',
      ['briefing', 'safe_to_spend'],
    ],
    ['¿Cuál es mi patrimonio neto y cuánto debo?', ['net_worth', 'debts']],
    ['mi patrimonio y cómo se reparte mi salario', ['net_worth', 'income_split']],
    ['mis deudas y mis cuentas por cobrar', ['debts', 'receivables']],
    ['deudas y por cobrar', ['debts', 'receivables']],
    ['mi saldo y luego mis deudas', ['balance', 'debts']],
    ['cuánto gasté y recibí este mes', ['movements', 'movements']],
    ['¿Cuánto tengo? ¿Cuánto puedo gastar?', ['balance', 'safe_to_spend']],
    ['saldo, mi patrimonio; deudas\npor cobrar', ['balance', 'net_worth', 'debts', 'receivables']],
    ['cuánto pagué este mes y cuánto recibí', ['movements', 'movements']],
  ] as const) {
    test(input, () => {
      const result = ask(input)
      expect(result.query?.kind).toBe('compound')
      expect(result.parsed.intent).toBe('query_compound')
      expect(result.query?.queries?.map((q) => q.kind)).toEqual([...kinds])
      expect(result.answer?.kind).toBe('compound')
      if (result.answer?.kind === 'compound')
        expect(result.answer.answers).toHaveLength(kinds.length)
      expect(result.steps).toBeUndefined()
      expect(result.candidates).toEqual([])
      expect(result.parsed.candidates).toEqual([])
      expect(result.parsed.handoff).toBeUndefined()
    })
  }

  test('keeps independent categories and periods, sharing only a single explicit period', () => {
    for (const input of [
      'cuánto gasté el mes pasado y cuánto recibí',
      'cuánto gasté y cuánto recibí el mes pasado',
      'gastos e ingresos del mes pasado',
    ]) {
      const queries = ask(input).query?.queries
      expect(queries?.map((q) => q.period?.id)).toEqual(['last_month', 'last_month'])
      expect(queries?.map((q) => q.movementKind)).toEqual(['expense', 'income'])
      expect(queries?.[1]?.category).toBeUndefined()
    }
    expect(
      ask('cuánto gasté ayer en comida y cuánto gasté hoy en transporte').query?.queries?.map(
        (q) => [q.category, q.period?.id],
      ),
    ).toEqual([
      ['Comida', 'yesterday'],
      ['Transporte', 'today'],
    ])
    expect(
      ask('cuánto gasté en comida y en transporte').query?.queries?.map((q) => q.category),
    ).toEqual(['Comida', 'Transporte'])
  })

  test('elliptical follow-up refers to the last child, recall restores the whole turn', () => {
    const query = ask('cuánto gasté este mes y cuánto recibí').query!
    const follow = ask('y el mes pasado', [query]).query!
    expect(follow).toMatchObject({
      kind: 'movements',
      movementKind: 'income',
      period: { id: 'last_month' },
    })
    expect(ask('vuelve a la anterior', [follow, query]).query).toEqual(query)
  })

  test('ellipses inherit the verb and date only within adjacent movement questions', () => {
    const categories = ask('cuánto gasté en comida y cuánto en transporte')
    expect(categories.query?.queries?.map((q) => [q.movementKind, q.category])).toEqual([
      ['expense', 'Comida'],
      ['expense', 'Transporte'],
    ])
    if (categories.answer?.kind !== 'compound') throw new Error('Falta la tarjeta')
    expect(categories.answer.answers[0]?.title).toContain('Comida')
    expect(categories.answer.answers[1]?.title).toContain('Transporte')
    expect(
      ask('saldo y gastos e ingresos del mes pasado').query?.queries?.map((q) => q.period?.id),
    ).toEqual([undefined, 'last_month', 'last_month'])
    expect(
      ask('cuánto he gastado hoy y cuánto he recibido ayer').query?.queries?.map((q) => [
        q.movementKind,
        q.period?.id,
      ]),
    ).toEqual([
      ['expense', 'today'],
      ['income', 'yesterday'],
    ])
  })

  test('asks to shorten the list instead of dropping questions', () => {
    const result = ask('saldo, deudas, por cobrar, gastos, ingresos')
    expect(result.query).toEqual({ kind: 'compound', overflow: true })
    expect(result.answer?.kind).toBe('clarify')
    expect(result.steps).toBeUndefined()
  })

  test('rebuilding keeps the original order and recomputes each child against current balances', () => {
    const original = ask('cuánto tengo y cuánto puedo gastar')
    const current = createSampleFinancialState(todayISO)
    const projection = projectCashFlow(current, { startDateISO: todayISO, horizonDays: 210 })
    const rebuild = (spec: QuerySpec) => buildBoundAnswer(spec, current, todayISO, projection)
    const restored = rebuild(original.query!)
    if (restored.kind !== 'compound') throw new Error('Falta la respuesta compuesta')
    expect(restored.answers).toEqual(original.query!.queries!.map(rebuild))
    expect(restored.answers[0]).toMatchObject({ kind: 'metric', amount: 6_050_000 })
    expect(restored).not.toEqual(original.answer)
    expect(
      rebuild({ kind: 'compound', queries: [original.query!, { kind: 'balance' }] }).kind,
    ).toBe('clarify')
  })

  test('preserves comparisons, tools and registration flows', () => {
    for (const input of [
      'compara cuánto gasté y cuánto recibí',
      'compara ingresos y gastos',
      'si gasto 40 mil y pago la cuota cuánto me queda',
      'reparte mi salario entre gastos y ahorro',
      'pagué el arriendo y dime cuánto me queda',
      'gasté 20 mil en café y cuánto recibí',
    ]) {
      expect(ask(input).query?.kind).not.toBe('compound')
    }
    expect(ask('gasté 20 mil en almuerzo y 15 mil en uber').steps).toHaveLength(2)
  })
})
