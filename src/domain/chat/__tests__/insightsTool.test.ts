import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { resolvePayCycle } from '../../payCycle'
import { projectCashFlow } from '../../projection'
import type { FinancialState, LedgerEntry, MovementRule } from '../../types'
import { normalizeText } from '../normalize'
import { buildInsightsAnswer, detectInsightsTopic } from '../query/insightsTool'

const today = '2026-12-15'
const rule: MovementRule = {
  id: 'rent',
  title: 'Arriendo',
  category: 'Vivienda',
  kind: 'expense',
  pocketId: 'operating',
  active: true,
  amount: 700000,
  frequency: 'monthly',
  dayOfMonth: 20,
  startDateISO: '2026-12-20',
}
function entry(date: string, amount: number, title = 'Música'): LedgerEntry {
  return {
    id: date + title,
    title,
    category: 'Otros',
    kind: 'rule_payment',
    effectiveDateISO: date,
    recordedDateISO: today,
    amount,
    pocketDeltas: { operating: amount },
    cashAffected: true,
  }
}

function ask(question: string, state: FinancialState) {
  const topic = detectInsightsTopic(normalizeText(question).text)
  expect(topic).toBeDefined()
  return buildInsightsAnswer(
    { kind: 'tool', topic, toolText: question },
    state,
    today,
    projectCashFlow(state, { startDateISO: today, horizonDays: 60 }),
    resolvePayCycle(state, [15, 30], today),
  )
}
test('queries resolve to the right view without hijacking current cycle and card questions', () => {
  expect(detectInsightsTopic('como cerre la quincena')).toBe('closing')
  expect(detectInsightsTopic('que suscripciones tengo')).toBe('subscriptions')
  expect(detectInsightsTopic('cuanto tengo en mi colchon')).toBe('floor')
  expect(detectInsightsTopic('hay movimientos recurrentes')).toBe('recurring')
  expect(detectInsightsTopic('como voy esta quincena')).toBeUndefined()
  expect(detectInsightsTopic('como termino el mes')).toBeUndefined()
  expect(detectInsightsTopic('si gasto 500 mil como quedo a fin de mes')).toBeUndefined()
  expect(detectInsightsTopic('llego hasta el cierre del mes')).toBeUndefined()
  expect(detectInsightsTopic('cuando es el cierre de mi tarjeta este mes')).toBeUndefined()
})
test('closing on payday includes prior expenses already in the balance and reports pending amounts separately', () => {
  const state = createEmptyFinancialState('2026-01-01')
  state.ledger = [
    entry('2026-11-30', 1000000),
    entry('2026-12-02', -680000),
    entry(today, 500000),
    { ...entry('2026-12-09', -1000), cashAffected: false },
  ]
  state.rules = [{ ...rule, startDateISO: '2026-12-08', frequency: 'once', amount: 120000 }]
  const result = ask('¿Cómo cerré la quincena?', state)
  expect(result).toMatchObject({ kind: 'metric', amount: 319000 })
  if (result.kind === 'metric') expect(result.caption).toContain('1 pago pendiente por $120.000')
})
test('floor reports the configured threshold and first projected shortfall, never the whole balance', () => {
  const state = createEmptyFinancialState(today)
  state.liquidityFloor = 500000
  state.pockets[0]!.balance = 1000000
  state.rules = [rule]
  const result = ask('¿Cuándo caigo por debajo del colchón?', state)
  // The first breach happens in December, the minimum after January's rent.
  expect(result).toMatchObject({ kind: 'metric', amount: 500000, secondary: { amount: -400000 } })
  if (result.kind === 'metric') expect(result.caption).toContain('$200.000')
  expect(ask('¿Cuánto tengo en mi colchón hoy?', state)).toMatchObject({
    amount: 500000,
    secondary: { amount: 1000000 },
  })
})
test('subscriptions match Control and recurring rules do not double count detected series', () => {
  const state = createEmptyFinancialState('2025-01-01')
  state.ledger = [
    ...['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'].map((date) => entry(date, -30000)),
    ...['2025-05-02', '2025-11-02', '2026-05-02', '2026-11-02'].map((date) =>
      entry(date, -120000, 'Revista'),
    ),
    ...['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'].map((date) =>
      entry(date, 500000, 'Ingreso'),
    ),
  ]
  state.rules = [
    {
      ...rule,
      id: 'music',
      title: 'Música',
      amount: 30000,
      startDateISO: '2026-09-05',
      dayOfMonth: 5,
    },
    rule,
    { ...rule, id: 'old', active: false },
  ]
  expect(ask('¿Qué suscripciones tengo?', state)).toMatchObject({
    kind: 'metric',
    amount: 50000,
    secondary: { amount: 600000 },
  })
  expect(ask('¿Cuánto suman mis gastos recurrentes?', state)).toMatchObject({ amount: 750000 })
  expect(ask('¿Qué ingresos recurrentes tengo?', state)).toMatchObject({ amount: 500000 })
  expect(ask('¿Hay movimientos recurrentes?', state)).toMatchObject({ amount: -250000 })
})
test('una suscripción nueva cuenta antes del primer pago sin incluir otros gastos de Ocio', () => {
  const state = createEmptyFinancialState(today)
  state.ledger = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'].map((date) =>
    entry(date, -30000, 'Mercado'),
  )
  state.rules = [
    { ...rule, id: 'music', title: 'Música', category: 'Ocio', subscription: true, amount: 25000 },
    { ...rule, category: 'Ocio' },
  ]
  expect(ask('¿Qué suscripciones tengo?', state)).toMatchObject({
    kind: 'metric',
    amount: 25000,
    secondary: { amount: 300000 },
  })
})
test('empty history avoids fictitious totals', () => {
  for (const text of ['cierre de quincena', 'suscripciones', 'movimientos recurrentes']) {
    expect(ask(text, createEmptyFinancialState(today)).kind).toBe('clarify')
  }
})
