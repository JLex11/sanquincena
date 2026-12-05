import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import type { FinancialState, MovementRule } from '../../types'
import { interpretChatMessage } from '../interpret'

const TODAY = '2026-12-04'

function rule(overrides: Partial<MovementRule>): MovementRule {
  return {
    id: 'rule',
    title: 'Regla',
    kind: 'expense',
    amount: 100_000,
    frequency: 'monthly',
    startDateISO: '2026-01-05',
    dayOfMonth: 5,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

function makeState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state.rules = [
    rule({
      id: 'rent',
      title: 'Arriendo',
      amount: 1_550_000,
      startDateISO: '2026-01-05',
      dayOfMonth: 5,
      category: 'Vivienda',
    }),
    rule({
      id: 'internet',
      title: 'Servicios e internet',
      amount: 380_000,
      startDateISO: '2026-01-12',
      dayOfMonth: 12,
      category: 'Servicios',
    }),
  ]
  return state
}

function interpret(text: string) {
  return interpretChatMessage(text, { state: makeState(), todayISO: TODAY })
}

function first(text: string) {
  return interpret(text).candidates[0]
}

describe('adversarial: typos', () => {
  test('recovers verb typos without losing the amount or title', () => {
    expect(first('gase 45 mil en almuerzo')?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      title: 'Almuerzo',
      category: 'Comida',
    })
    expect(first('gastte 45 mil en uber')?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      title: 'Uber',
      category: 'Transporte',
    })
    expect(first('recivi 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
    })
    expect(first('almuerso 45 mil')?.draft.category).toBe('Comida')
  })

  test('a category typo wins over a similar verb', () => {
    expect(first('salrio 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      title: 'Salrio',
      category: 'Ingresos',
    })
  })

  test('a verb typo does not become a similar category', () => {
    expect(first('recivi 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
    })
    expect(first('recivi 3 millones')?.draft.category).toBeUndefined()
  })

  test('a typo still matches an existing rule as a payment', () => {
    expect(first('paguue el arriendo')?.intent).toBe('mark_paid')
    expect(first('pagueelarriendoayer')?.intent).toBe('mark_paid')
  })

  test('does not read a noun as a similar verb', () => {
    const bandage = first('venda 20 mil')
    expect(bandage?.draft.kind).toBe('expense')
    expect(bandage?.draft.title).toBe('Venda')
  })

  test('recovers a typo inside a glued payment phrase', () => {
    expect(first('paguueelarriendo')?.intent).toBe('mark_paid')
  })

  test('recovers glued verbs followed by articles and titles', () => {
    expect(first('vendielcarro20millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 20_000_000,
      title: 'Carro',
    })
    expect(first('semefue20milen taxi')?.draft).toMatchObject({
      kind: 'expense',
      amount: 20_000,
      title: 'Taxi',
      category: 'Transporte',
    })
    expect(first('consignaron2millones')?.draft.kind).toBe('income')
  })

  test('recovers transposed letters', () => {
    expect(first('gsate 45 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
    })
  })

  test('segments and queries glued question phrases', () => {
    expect(interpret('cuantomegaste').parsed.intent).toBe('query_movements')
    expect(interpret('comogastemiplata').parsed.intent).toBe('query_movements')
    expect(interpret('medebes300mil').parsed.intent).toBe('query_receivables')
    expect(interpret('quientienemideuda').parsed.intent).toBe('query_receivables')
  })

  test('recovers typos inside compound income verbs', () => {
    expect(first('me lleho el salario 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
    })
  })
})

describe('adversarial: glued words', () => {
  test('repairs verbs, amounts and articles glued together', () => {
    expect(first('gaste45mil')?.draft.amount).toBe(45_000)
    expect(first('gaste45milenalmuerzo')?.draft).toMatchObject({
      amount: 45_000,
      title: 'Almuerzo',
      category: 'Comida',
    })
    expect(first('pagueelarriendo')?.intent).toBe('mark_paid')
    expect(first('todoslosmeses120mildeinternet')?.draft).toMatchObject({
      amount: 120_000,
      title: 'Internet',
      category: 'Servicios',
      frequency: 'monthly',
    })
    expect(first('mellegosalario3millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      title: 'Salario',
    })
  })
})

describe('adversarial: keyword-only input', () => {
  test('turns single keywords into partial drafts or rule payments', () => {
    const salary = first('salario')
    expect(salary?.draft).toMatchObject({ kind: 'income', category: 'Ingresos' })
    expect(salary?.draft.amount).toBeUndefined()

    const market = first('mercado')
    expect(market?.draft).toMatchObject({ kind: 'expense', category: 'Comida' })
    expect(market?.draft.amount).toBeUndefined()

    expect(first('arriendo')?.intent).toBe('mark_paid')
    expect(first('internet')?.intent).toBe('mark_paid')
  })

  test('takes the amount from the rule for a bare rule keyword', () => {
    const rent = first('arriendo')
    expect(rent?.intent).toBe('mark_paid')
    expect(rent?.draft.amount).toBe(1_550_000)
    expect(rent?.missing).toEqual([])
    expect(first('salario')?.missing).toContain('amount')
  })

  test('query keywords do not create movements', () => {
    for (const text of [
      'cuanto gaste',
      'cuanto tengo',
      'como voy',
      'cuanto debo',
      'quien me debe',
      'que pagos vienen',
      'grafica',
      'saldo',
    ]) {
      const result = interpret(text)
      expect(result.parsed.intent.startsWith('query_')).toBe(true)
      expect(result.candidates).toEqual([])
    }
  })
})

describe('adversarial: false positives', () => {
  test('does not read amounts inside unrelated words', () => {
    const milanesa = interpret('la milanesa')
    expect(milanesa.parsed.entities.amounts).toEqual([])
    expect(milanesa.candidates[0]?.draft.amount).toBeUndefined()
    expect(milanesa.candidates[0]?.draft.title).toBe('Milanesa')
  })

  test('keeps rent as a title and not as the remunerated pocket', () => {
    expect(first('pague la renta de la casa')?.draft).toMatchObject({
      title: 'Renta de la casa',
      category: 'Vivienda',
      pocketId: 'operating',
    })
  })

  test('does not split innocent words into prepositions', () => {
    expect(first('parque 5 mil')?.draft.title).toBe('Parque')
    expect(first('parqueadero 5 mil')?.draft.title).toBe('Parqueadero')
    expect(first('parqueadero 5 mil')?.draft.category).toBe('Transporte')
  })

  test('keeps close categories apart', () => {
    expect(first('cine 20 mil')?.draft.category).toBe('Ocio')
    expect(first('cena 40 mil')?.draft.category).toBe('Comida')
    expect(first('gas 30 mil')?.draft.category).toBe('Servicios')
  })

  test('does not match a rule when the explicit amount differs', () => {
    expect(
      interpret('pague el arriendo 1.500.000').candidates.some((c) => c.intent === 'mark_paid'),
    ).toBe(false)
    expect(interpret('internet 120 mil').candidates.some((c) => c.intent === 'mark_paid')).toBe(
      false,
    )
    expect(first('pague el arriendo 1.550.000')?.intent).toBe('mark_paid')
  })

  test('separates dates from amounts', () => {
    const dateOnly = interpret('el 15')
    expect(dateOnly.parsed.entities.amounts).toEqual([])
    expect(dateOnly.parsed.entities.dates[0]?.dateISO).toBe('2026-12-15')

    expect(first('30 de noviembre 45 mil en regalos')?.draft).toMatchObject({
      amount: 45_000,
      title: 'Regalos',
      startDateISO: '2026-11-30',
    })
    expect(first('gaste 45 mil en 2 almuerzos')?.draft).toMatchObject({
      amount: 45_000,
      title: 'Almuerzos',
      category: 'Comida',
    })
  })

  test('does not produce a movement from punctuation or gibberish', () => {
    for (const text of ['...', '$', '?']) {
      const result = interpret(text)
      expect(result.candidates.every((candidate) => candidate.draft.amount === undefined)).toBe(
        true,
      )
    }
  })
})

describe('adversarial: normalization and amounts', () => {
  test('handles accents, uppercase, currency suffixes and written numbers', () => {
    expect(first('GASTÉ 45 MIL EN ALMUERZO')?.draft).toMatchObject({
      amount: 45_000,
      title: 'Almuerzo',
    })
    expect(first('gaste $45.000')?.draft.amount).toBe(45_000)
    expect(first('gaste 45k')?.draft.amount).toBe(45_000)
    expect(first('gaste 1,2M')?.draft.amount).toBe(1_200_000)
    expect(first('gaste cuarenta y cinco mil')?.draft.amount).toBe(45_000)
  })

  test('recognizes common payment verbs', () => {
    expect(first('pago el arriendo')?.draft.kind).toBe('expense')
    expect(first('abone 500 mil a la tarjeta')?.draft).toMatchObject({
      kind: 'expense',
      amount: 500_000,
      title: 'Tarjeta',
      category: 'Deudas',
    })
    expect(first('saque 200 mil')?.draft.kind).toBe('expense')
  })

  test('recognizes transfers without creating a movement', () => {
    const transfer = interpret('transferencia 200 mil')
    expect(transfer.parsed.intent).toBe('transfer_pockets')
    expect(transfer.candidates).toEqual([])
    expect(interpret('ahorro 200 mil').parsed.intent).toBe('transfer_pockets')
    expect(interpret('ahorrar 200 mil').parsed.intent).toBe('transfer_pockets')
  })

  test('does not turn a loan to a friend into an expense', () => {
    const loan = interpret('prestar 20 mil')
    expect(loan.parsed.intent).toBe('create_receivable')
    expect(loan.candidates).toEqual([])
    expect(first('abono 20 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 20_000,
      category: 'Deudas',
    })
  })

  test('does not turn a projected debt into an expense', () => {
    const debt = interpret('deuda 500 mil')
    expect(debt.parsed.intent).toBe('create_debt')
    expect(debt.candidates).toEqual([])
    expect(interpret('prestamo 2 millones').parsed.intent).toBe('create_debt')
    expect(first('pague la deuda 500 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 500_000,
      title: 'Deuda',
    })
  })

  test('treats bare plural nouns as queries, not half-filled drafts', () => {
    expect(interpret('gastos').parsed.intent).toBe('query_movements')
    expect(interpret('ingresos').parsed.intent).toBe('query_movements')
    expect(interpret('pagos').parsed.intent).toBe('query_upcoming')
    expect(interpret('deuda').parsed.intent).toBe('query_debts')
    expect(interpret('tarjeta').parsed.intent).toBe('query_debts')
    expect(interpret('cuantotengo').parsed.intent).toBe('query_balance')
    expect(interpret('quienmedebe').parsed.intent).toBe('query_receivables')
    expect(interpret('cuantodebo').parsed.intent).toBe('query_debts')
  })

  test('keeps the quincena category only when it is not a frequency phrase', () => {
    expect(first('quincena 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      title: 'Quincena',
      category: 'Ingresos',
      frequency: 'once',
    })
    expect(first('cada 15 dias 120 mil de internet')?.draft).toMatchObject({
      amount: 120_000,
      title: 'Internet',
      category: 'Servicios',
      frequency: 'biweekly',
    })
  })

  test('a weekly adjective does not swallow a valid amount or date', () => {
    expect(first('pague el mercado semanal el sabado 45 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      startDateISO: '2026-12-05',
      title: 'Mercado',
      category: 'Comida',
      frequency: 'weekly',
    })
  })
})
