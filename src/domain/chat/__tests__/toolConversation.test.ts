import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { interpretChatMessage } from '../interpret'
import { parseChatMessage } from '../parse'
import type { ToolTopic } from '../query/types'

const todayISO = '2026-12-13'
const cases: Record<ToolTopic, string> = {
  overtime: '¿Cuánto me deben por horas extra?',
  severance: '¿Cuánto me llega de cesantías?',
  severance_interest: '¿Cuánto gano de intereses de cesantías?',
  vacation: '¿Cuántos días de vacaciones tengo?',
  settlement: '¿Cuánto vale mi liquidación?',
  net_salary: '¿Cuánto recibo de salario neto?',
  card: '¿Cuándo corta mi tarjeta?',
  debt_plan: '¿Qué deuda debería pagar primero?',
  prepayment: 'Simula un abono de 200 mil a Nu',
  credit: 'Compara créditos de 5 millones al 18% y al 22% a 24 meses',
  scenario: '¿Qué pasa si se retrasa mi salario 7 días?',
  closing: '¿Cómo cerré la quincena?',
  floor: '¿Cuánto tengo en mi colchón?',
  subscriptions: '¿Qué suscripciones tengo?',
  recurring: '¿Hay movimientos recurrentes?',
  allocation: 'Reparte un millón, 200 mil a la deuda y 300 mil a la meta',
  goal_create: 'Crea una meta llamada Café por 2 millones al 30/04/2027',
  goal_edit: 'Cambia la meta Viaje a 3 millones',
  business_summary: '¿Cómo va el mes del negocio?',
  business_payroll: '¿Cuánto cuesta mi nómina?',
}
function fixture() {
  const state = createEmptyFinancialState(todayISO)
  state.goals = [
    {
      id: 'v',
      title: 'Viaje',
      pocketId: 'viaje',
      targetAmount: 900000,
      status: 'active',
      createdAtISO: todayISO,
    },
  ]
  state.debts = [
    {
      id: 'n',
      name: 'Nu',
      kind: 'loan',
      annualRateEA: 0.2,
      monthlyPayment: 120000,
      balance: 900000,
      cutoffDay: 10,
      paymentDay: 15,
      active: true,
      extraPayments: [],
    },
  ]
  return state
}
for (const [topic, text] of Object.entries(cases))
  test(text, () => {
    const state = fixture()
    const before = JSON.stringify(state)
    const result = interpretChatMessage(text, {
      todayISO,
      state,
      ...(topic === 'business_summary' || topic === 'business_payroll'
        ? { activeProfile: 'business' as const }
        : {}),
      lastQuery: { kind: 'movements', movementKind: 'income' },
    })
    expect(result.query).toMatchObject({ kind: 'tool', topic })
    expect(result.answer).toBeDefined()
    expect(result.candidates).toHaveLength(0)
    expect(result.steps).toBeUndefined()
    expect(result.parsed.handoff).toBeUndefined()
    expect(JSON.stringify(state)).toBe(before)
  })

test('review uses only the requested changes and preserves accents and dates', () => {
  const state = fixture()
  const ask = (text: string) => interpretChatMessage(text, { state, todayISO }).answer
  expect(ask(cases.goal_create)).toMatchObject({
    review: {
      kind: 'goal',
      prefill: { title: 'Café', targetAmount: 2000000, targetDateISO: '2027-04-30' },
    },
  })
  expect(ask(cases.goal_edit)).toMatchObject({
    review: { goalId: 'v', prefill: { targetAmount: 3000000 } },
  })
  expect(ask('Aumenta mi meta de Viaje en 100 mil')).toMatchObject({
    review: { prefill: { targetAmount: 1000000 } },
  })
  expect(ask('Renombra mi meta Viaje a Perú')).toMatchObject({
    review: { prefill: { title: 'Perú' } },
  })
  expect(ask('Quiero ahorrar 2 millones para vacaciones')).toMatchObject({
    review: { prefill: { title: 'Vacaciones', targetAmount: 2000000 } },
  })
  for (const text of [
    'Crea meta bici de -200000',
    'Crea una meta de 500 mil para el 31 de abril',
    'Crea meta de 100 USD',
    'Cambia mi meta de zapatos a 100 mil',
  ])
    expect(ask(text)?.kind).toBe('clarify')
  state.goals![0]!.vehicleRuleId = 'moto'
  expect(ask(cases.goal_edit)).toMatchObject({ title: 'Meta de Mi moto' })
})

test('one income, one review, no fallback to an unrelated pocket', () => {
  const state = fixture()
  const ask = (text: string) => interpretChatMessage(text, { state, todayISO }).answer
  expect(ask(cases.allocation)).toMatchObject({
    amount: 500000,
    review: {
      kind: 'allocation',
      amount: 1000000,
      debtAmount: 200000,
      debtId: 'n',
      goalAmount: 300000,
      goalId: 'v',
    },
  })
  expect(ask('Reparte 500 mil, 300 mil a la deuda y 400 mil a mi meta')).toMatchObject({
    title: 'El reparto supera el ingreso',
  })
  expect(ask('Reparte un millón, 200 mil a mi meta Zapatos')).toMatchObject({
    title: 'Revisa el reparto',
    review: { amount: 1000000 },
  })
})

test('actual payments retain the existing transaction parser', () => {
  for (const input of [
    'Recibí 400 mil de cesantías',
    'Gasté 20 mil en una suscripción',
    'Aboné 200 mil a mi tarjeta',
    'Me pagaron 100 mil de horas extra',
  ]) {
    expect(parseChatMessage(input, { todayISO }).intent).toBe('create_movement')
  }
})
