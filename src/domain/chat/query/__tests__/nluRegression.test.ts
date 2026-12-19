import { describe, expect, test } from 'bun:test'
import { createSampleFinancialState } from '../../../backup'
import { projectCashFlow } from '../../../projection'
import { interpretChatMessage } from '../../interpret'

const TODAY = '2026-12-18'

function createFixture() {
  const state = createSampleFinancialState(TODAY)
  state.debts.push({
    ...state.debts[0]!,
    id: 'sample-debt-2',
    name: 'Crédito Comfama',
    kind: 'loan',
    balance: 950_000,
    monthlyPayment: 160_000,
    annualRateEA: 0.245,
    cutoffDay: 1,
    paymentDay: 28,
    extraPayments: [],
    active: true,
  })
  state.ledger = state.ledger ?? []
  state.ledger.push(
    {
      id: 'nlu-1',
      kind: 'rule_payment',
      effectiveDateISO: '2026-11-10',
      recordedDateISO: '2026-11-10',
      amount: -600_000,
      pocketDeltas: { operating: -600_000 },
      cashAffected: true,
      title: 'Mercado',
      category: 'Alimentación',
    },
    {
      id: 'nlu-2',
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-10',
      recordedDateISO: '2026-12-10',
      amount: -700_000,
      pocketDeltas: { operating: -700_000 },
      cashAffected: true,
      title: 'Mercado',
      category: 'Alimentación',
    },
    {
      id: 'nlu-3',
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-15',
      recordedDateISO: '2026-12-15',
      amount: 3_600_000,
      pocketDeltas: { operating: 3_600_000 },
      cashAffected: true,
      title: 'Salario',
      category: 'Salario',
    },
  )
  const projection = projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: 120,
    includeTimelineEvents: true,
  })
  return { state, projection }
}

describe('NLU regression suite', () => {
  const { state, projection } = createFixture()

  const run = (text: string) => interpretChatMessage(text, { todayISO: TODAY, state, projection })

  test('routes natural future projection phrasings to projection', () => {
    const phrases = [
      'como estara mi saldo en 30 dias',
      'cómo estará mi saldo en 30 días',
      'como estara mi plata en 15 dias',
      'como quedara mi saldo a fin de mes',
      'cual sera mi saldo en un mes',
      'cuanto tendre el proximo mes',
      'saldo en 30 dias',
      'aguanto hasta la quincena',
      'voy a quedar en rojo',
      'en que fecha quedo en negativo',
    ]
    for (const phrase of phrases) {
      expect(run(phrase).query?.kind).toBe('projection')
    }
  })

  test('routes comparisons without falling into create_movement', () => {
    expect(run('diciembre vs noviembre').query?.comparePeriod).toBeDefined()
    expect(run('compara gastos de este mes y el pasado').query?.compare).toBe('previous_period')
    expect(run('comparar mis gastos con el mes pasado').query?.compare).toBe('previous_period')
    expect(run('gaste mas o menos que el mes pasado').query?.compare).toBe('previous_period')
  })

  test('routes breakdown, trend, yields, income, savings, and upcoming phrasings', () => {
    expect(run('en que se me fue la plata este mes').query?.kind).toBe('breakdown')
    expect(run('donde se me va la plata').query?.kind).toBe('breakdown')
    expect(run('como han evolucionado mis gastos').query?.kind).toBe('trend')
    expect(run('gastos ultimos 3 meses').query?.kind).toBe('trend')
    expect(run('ingresos vs gastos ultimos 6 meses').query?.kind).toBe('trend')
    expect(run('cuanto rentan mis bolsillos').query?.kind).toBe('yields')
    expect(run('cuanto he ganado este mes').query?.movementKind).toBe('income')
    expect(run('cuanto ahorro al mes').query?.measure).toBe('savings')
    expect(run('cuanto gasto al dia').query?.measure).toBe('average_daily')
    expect(run('que se me vence esta semana').query?.kind).toBe('upcoming')
    expect(run('cuanto pago en cuotas').query?.kind).toBe('debts')
  })

  test('matches distinctive debt name tokens in prepayment simulations', () => {
    const res = run('si abono 300k a comfama')
    expect(res.query?.kind).toBe('tool')
    expect(res.query?.topic).toBe('prepayment')
    expect(res.answer?.kind).toBe('metric')
  })

  test('routes everyday what-if affordability phrasings to what_if', () => {
    const phrases = [
      'me alcanza para un celular de 2 millones',
      'puedo comprar unos tenis de 400 mil',
      'si me pagan 500 mil extra',
      'me alcanzan 500 mil para el mercado',
    ]
    for (const phrase of phrases) {
      expect(run(phrase).query?.kind).toBe('what_if')
    }
    expect(run('si me pagan 500 mil extra').query?.whatIfMode).toBe('income')
  })

  test('handles common chat typos cleanly', () => {
    expect(run('k debo pagar').query?.kind).toBe('upcoming')
    expect(run('cuanto tngo libre').query?.kind).toBe('safe_to_spend')
    expect(run('cuanto me keda').query?.kind).toBe('balance')
    expect(run('cmo voy').query?.kind).toBe('projection')
  })

  test('keeps direct registrations out of the query lane', () => {
    const registrations = [
      'me llego el sueldo de 3 millones',
      'si gaste 50 mil en comida',
      'pague 200 mil de la tarjeta',
      'compre un almuerzo de 25 mil',
      'abone 100 mil a comfama',
      'debo pagar el arriendo de 900 mil el 5',
      'me pagaron 100 mil que me debian',
    ]
    for (const phrase of registrations) {
      expect(run(phrase).query).toBeUndefined()
    }
  })
})
