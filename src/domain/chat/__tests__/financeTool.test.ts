import { expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { resolvePayCycle } from '../../payCycle'
import { projectCashFlow } from '../../projection'
import type { Debt } from '../../types'
import { normalizeText } from '../normalize'
import { buildFinanceAnswer, detectFinanceTopic } from '../query/financeTool'

const today = '2028-02-10'
const nu: Debt = {
  id: 'nu',
  name: 'Nu',
  kind: 'credit_card',
  annualRateEA: 0.25,
  monthlyPayment: 120000,
  balance: 900000,
  cutoffDay: 31,
  paymentDay: 15,
  active: true,
  extraPayments: [],
}
const loan: Debt = {
  ...nu,
  id: 'loan',
  name: 'Carro',
  kind: 'loan',
  annualRateEA: 0.1,
  balance: 400000,
}
function fixture() {
  const state = createEmptyFinancialState(today)
  state.debts = [nu, loan]
  state.pockets.find((p) => p.id === 'operating')!.balance = 500000
  state.rules = [
    {
      id: 'i',
      kind: 'income',
      title: 'Salario',
      startDateISO: '2028-02-15',
      dayOfMonth: 15,
      amount: 2000000,
      frequency: 'monthly',
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    },
    {
      id: 'e',
      kind: 'expense',
      title: 'Arriendo',
      startDateISO: '2028-02-17',
      dayOfMonth: 17,
      amount: 800000,
      frequency: 'monthly',
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    },
  ]
  function ask(toolText: string, selectionId?: string) {
    const topic = detectFinanceTopic(normalizeText(toolText).text)
    if (!topic) throw Error(toolText)
    return buildFinanceAnswer(
      { kind: 'tool', topic, toolText, selectionId },
      state,
      today,
      projectCashFlow(state, { startDateISO: today, horizonDays: 90 }),
      resolvePayCycle(state, [15, 30], today),
    )
  }
  return { ask, state }
}

test('credit card cutoff clamps leap February, actual overdue installments remain visible', () => {
  const { ask, state } = fixture()
  const query = '¿Cuándo corta mi tarjeta?'
  expect(ask(query)).toMatchObject({
    kind: 'metric',
    amount: 120000,
    caption: 'Corte el 29 Feb 2028. Pago el 15 Feb 2028.',
  })
  state.debts = [{ ...nu, scheduleStartDateISO: '2028-01-01' }]
  expect(ask('¿Cuándo pago mi tarjeta?')).toMatchObject({
    caption: 'Corte el 29 Feb 2028. Pago vencido el 15 Ene 2028.',
  })
  expect(ask('Simula un abono de 100 mil a Nu').kind).toBe('clarify')
  state.debts = [loan]
  expect(ask(query).kind).toBe('clarify')
})
test('payoff plan respects the strategy and identifies the targeted principal', () => {
  const { ask } = fixture()
  expect(ask('¿Qué deuda debería pagar primero?')).toMatchObject({
    title: 'Primero Nu',
    amount: 900000,
  })
  expect(ask('Plan de deudas bola de nieve')).toMatchObject({
    title: 'Primero Carro',
    amount: 400000,
  })
})
test('prepayments clarify ambiguous debts, cap principal, and never mutate the state', () => {
  const { ask, state } = fixture()
  const before = JSON.stringify(state)
  const question = 'Simula un abono de un millón'
  expect(ask(question).kind).toBe('clarify')
  const capped = ask('Simula un abono de 1 millón', 'loan')
  if (capped.kind !== 'metric') throw Error('Expected prepayment')
  expect(capped.caption).toContain('$400.000')
  expect(ask('Simula un abono de 1 millón', 'missing').kind).toBe('clarify')
  expect(ask('¿Cuánto puedo abonar a mi deuda Nu?')).toMatchObject({
    kind: 'metric',
    amount: 500000 - loan.monthlyPayment - nu.monthlyPayment,
  })
  expect(JSON.stringify(state)).toBe(before)
})
test('comparison separates principal, annual rates and terms, including decimal commas', () => {
  const { ask } = fixture()
  expect(ask('Compara créditos de 5 millones al 18% y al 22% a 24 meses')).toMatchObject({
    kind: 'metric',
    amount: 5913836,
  })
  expect(
    ask('Compara créditos de 5 millones al 20% a 24 meses y al 21,5% a 12 meses'),
  ).toMatchObject({ title: 'Menor pago total · Oferta B' })
  expect(ask('Compara créditos de 5 millones al 1% mensual y al 22% a 24 meses').kind).toBe(
    'clarify',
  )
  expect(ask('Simula un crédito de 500 mil al 15% a 300 meses').kind).toBe('clarify')
})
test('income delay and recurring change simulate against a fresh baseline', () => {
  const { ask, state } = fixture()
  const before = JSON.stringify(state)
  const delay = ask('¿Qué pasa si se retrasa mi salario 7 días?')
  if (delay.kind !== 'metric') throw Error('Expected income delay')
  expect(delay.caption).toContain('22 Feb 2028')
  const adjust = ask('¿Qué pasa si sube el arriendo a 900 mil?')
  if (adjust.kind !== 'metric' || adjust.detail?.kind !== 'tool') throw Error('Expected adjustment')
  expect(adjust.detail.rows.at(-1)).toEqual({ label: 'Diferencia al final', amount: -300000 })
  expect(ask('¿Qué pasa si el salario se retrasa?').kind).toBe('clarify')
  expect(JSON.stringify(state)).toBe(before)
})
test('preserves simple simulations and actual payments', () => {
  for (const text of [
    'y si pago 300k a la tarjeta',
    'abone 500 mil a la tarjeta',
    'abono 20 mil',
    'cuanto debo de la tarjeta',
  ])
    expect(detectFinanceTopic(text)).toBeUndefined()
})
