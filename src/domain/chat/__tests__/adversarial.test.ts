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
  test('turns single keywords into partial drafts, never rule payments', () => {
    const salary = first('salario')
    expect(salary?.draft).toMatchObject({ kind: 'income', category: 'Ingresos' })
    expect(salary?.draft.amount).toBeUndefined()

    const market = first('mercado')
    expect(market?.draft).toMatchObject({ kind: 'expense', category: 'Comida' })
    expect(market?.draft.amount).toBeUndefined()

    // A bare noun is not proof of payment: it stays a partial create draft
    // without an amount ("pague el arriendo" is what promotes mark_paid).
    expect(first('arriendo')?.intent).toBe('create_movement')
    expect(first('arriendo')?.draft.amount).toBeUndefined()
    expect(first('internet')?.intent).toBe('create_movement')
    expect(first('internet')?.draft.amount).toBeUndefined()
  })

  test('does not take the amount from the rule for a bare rule keyword', () => {
    const rent = first('arriendo')
    expect(rent?.intent).toBe('create_movement')
    expect(rent?.draft.amount).toBeUndefined()
    expect(rent?.missing).toContain('amount')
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
    // "cada 15 dias" is twice a month (semimonthly), not every two weeks.
    expect(first('cada 15 dias 120 mil de internet')?.draft).toMatchObject({
      amount: 120_000,
      title: 'Internet',
      category: 'Servicios',
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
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

describe('adversarial: P0 lexicon, segmenter and intent regressions', () => {
  test('keeps alphanumeric merchant names intact without corrupting amounts', () => {
    expect(first('d1 120 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 120_000,
      title: 'D1',
    })
    expect(first('pague 30 mil en ps5 store')?.draft).toMatchObject({
      kind: 'expense',
      amount: 30_000,
      title: 'Ps5 store',
    })
  })

  test('does not misclassify common nouns via fuzzy kind matching', () => {
    expect(first('almuerzo en el centro 25 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 25_000,
      category: 'Comida',
    })
    expect(first('taxi al centro 15 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 15_000,
      category: 'Transporte',
    })
    expect(first('bono 500 mil')?.draft).toMatchObject({
      kind: 'income',
      amount: 500_000,
      title: 'Bono',
      category: 'Ingresos',
    })
    expect(first('sueldos 3 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      title: 'Sueldos',
      category: 'Ingresos',
    })
    expect(first('predial 800 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 800_000,
      title: 'Predial',
    })
  })

  test('preserves movement direction on charges, bills and payroll', () => {
    expect(first('me cobraron 50 mil de comision')?.draft).toMatchObject({
      kind: 'expense',
      amount: 50_000,
      title: 'Comision',
    })
    expect(first('me descontaron 100 mil de nomina')?.draft).toMatchObject({
      kind: 'expense',
      amount: 100_000,
    })
    expect(first('me debitaron 45 mil de netflix')?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      category: 'Ocio',
    })
    expect(first('me llego el recibo del agua de 85 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 85_000,
      category: 'Servicios',
    })
    expect(first('pago de nomina 2 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 2_000_000,
      category: 'Ingresos',
    })
    expect(first('el 15 y 30 de cada mes recibo 1.5 millones')?.draft).toMatchObject({
      kind: 'income',
      amount: 1_500_000,
    })
  })

  test('does not hijack person transfers or colloquial phrases as pocket transfers', () => {
    expect(interpret('transferi 100 mil a juan').parsed.intent).toBe('create_movement')
    expect(interpret('le pase 50 mil a maria por nequi').parsed.intent).toBe('create_movement')
    expect(interpret('pase por el d1 y gaste 80 mil').parsed.intent).toBe('create_movement')
    expect(interpret('ahorre 50 mil comprando en promocion').parsed.intent).toBe('create_movement')
  })

  test('distinguishes debt vs receivable direction on colloquial loans', () => {
    expect(interpret('me fio 30 mil el de la tienda').parsed.intent).toBe('create_debt')
    expect(interpret('le fie 30 mil a carlos').parsed.intent).toBe('create_receivable')
    expect(interpret('le quede debiendo 50 mil a juan').parsed.intent).toBe('create_debt')
    expect(interpret('me prestaron 500 mil').parsed.intent).toBe('create_debt')
    expect(interpret('pedi prestado 1 millon a mi tio').parsed.intent).toBe('create_debt')
    expect(interpret('andres me quedo debiendo 45 mil del almuerzo').parsed.intent).toBe(
      'create_receivable',
    )
  })

  test('does not create a movement draft on negated statements', () => {
    expect(interpret('hoy no gaste nada').parsed.intent).toBe('unknown')
    expect(interpret('no compre el almuerzo de 20 mil').parsed.intent).toBe('unknown')
    expect(interpret('casi me gasto 200 mil en unos tenis pero no los compre').parsed.intent).toBe(
      'unknown',
    )
  })

  test('resolves past weekday phrases to the previous week', () => {
    // TODAY is Friday 2026-12-04 -> "el lunes pasado" is Monday 2026-11-30
    expect(first('el lunes pasado pague 40 mil de taxi')?.draft).toMatchObject({
      kind: 'expense',
      amount: 40_000,
      startDateISO: '2026-11-30',
      category: 'Transporte',
    })
  })
})

describe('adversarial: P1 Colombian/LATAM slang, dates and natural queries', () => {
  test('parses Colombian money slang (lucas, palos, y medio, implicit hundreds)', () => {
    expect(first('me gaste 20 lucas en almuerzo')?.draft).toMatchObject({
      kind: 'expense',
      amount: 20_000,
      ambiguousAmount: false,
      category: 'Comida',
    })
    expect(first('una luca en un tinto')?.draft).toMatchObject({
      kind: 'expense',
      amount: 1_000,
      category: 'Comida',
    })
    expect(first('me gaste dos lucas en bus')?.draft).toMatchObject({
      kind: 'expense',
      amount: 2_000,
      category: 'Transporte',
    })
    expect(first('me pagaron 2 palos de sueldo')?.draft).toMatchObject({
      kind: 'income',
      amount: 2_000_000,
      category: 'Ingresos',
    })
    expect(first('pague un palo y medio de arriendo')?.draft).toMatchObject({
      kind: 'expense',
      amount: 1_500_000,
      category: 'Vivienda',
    })
    expect(first('me cayo medio palo de prima')?.draft).toMatchObject({
      kind: 'income',
      amount: 500_000,
      category: 'Ingresos',
    })
    expect(first('recibi 3 millones y medio de nomina')?.draft).toMatchObject({
      kind: 'income',
      amount: 3_500_000,
      title: 'Nomina',
      category: 'Ingresos',
    })
    expect(first('pague un millon doscientos de arriendo')?.draft).toMatchObject({
      kind: 'expense',
      amount: 1_200_000,
      category: 'Vivienda',
    })
  })

  test('recognizes Colombian/LATAM verbs, merchants and categories', () => {
    expect(first('me giraron 500 mil por un diseño')?.draft).toMatchObject({
      kind: 'income',
      amount: 500_000,
    })
    expect(first('me pasaron 200 mil por nequi')?.draft).toMatchObject({
      kind: 'income',
      amount: 200_000,
    })
    expect(first('me devolvieron 50 mil del restaurante')?.draft).toMatchObject({
      kind: 'income',
      amount: 50_000,
    })
    expect(first('corone un camello de 400 mil')?.draft).toMatchObject({
      kind: 'income',
      amount: 400_000,
    })
    expect(first('merque 180 mil en el d1')?.draft).toMatchObject({
      kind: 'expense',
      amount: 180_000,
      category: 'Comida',
    })
    expect(first('corrientazo 18 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 18_000,
      category: 'Comida',
    })
    expect(first('pasaje 3200')?.draft).toMatchObject({
      kind: 'expense',
      amount: 3_200,
      category: 'Transporte',
    })
    expect(first('epm 180 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 180_000,
      category: 'Servicios',
    })
    expect(first('polas 40 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 40_000,
      category: 'Ocio',
    })
    expect(first('gym 90 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 90_000,
      category: 'Salud',
    })
  })

  test('resolves antier and hace N dias relative dates', () => {
    // TODAY is 2026-12-04
    expect(first('antier gaste 25 mil en almuerzo')?.draft).toMatchObject({
      kind: 'expense',
      amount: 25_000,
      startDateISO: '2026-12-02',
      category: 'Comida',
    })
    expect(first('hace 3 dias gaste 50 mil en comida')?.draft).toMatchObject({
      kind: 'expense',
      amount: 50_000,
      startDateISO: '2026-12-01',
      category: 'Comida',
    })
  })

  test('classifies natural Colombian/LATAM questions as queries', () => {
    expect(interpret('cuanta plata me queda').parsed.intent).toBe('query_balance')
    expect(interpret('como ando de plata este mes').parsed.intent).toBe('query_projection')
    expect(interpret('en que se me fue la plata este mes').parsed.intent).toBe('query_movements')
    expect(interpret('que me falta por pagar este mes').parsed.intent).toBe('query_upcoming')
    expect(interpret('me alcanza la plata para pagar el arriendo').parsed.intent).toBe(
      'query_projection',
    )
    expect(interpret('si gasto 500 mil en un celular como quedo a fin de mes').parsed.intent).toBe(
      'query_projection',
    )
    expect(interpret('cual fue mi gasto mas grande este mes').parsed.intent).toBe('query_movements')
    expect(interpret('a quien le debo plata').parsed.intent).toBe('query_debts')
    expect(interpret('muestrame mis gastos de diciembre').parsed.intent).toBe('query_movements')
  })
})

describe('adversarial: P2 natural arithmetic and chained operations', () => {
  test('evaluates unit multiplication, bill splitting (vaca) and tip percentages', () => {
    expect(first('compre 2 cafes de 6 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 12_000,
      category: 'Comida',
    })
    expect(first('3 cervezas a 5 mil cada una')?.draft).toMatchObject({
      kind: 'expense',
      amount: 15_000,
      category: 'Ocio',
    })
    expect(first('la cuenta fue 120 mil entre 4')?.draft).toMatchObject({
      kind: 'expense',
      amount: 30_000,
    })
    expect(first('pague 50 mil mas 10% de propina')?.draft).toMatchObject({
      kind: 'expense',
      amount: 55_000,
    })
    // "por" indicates total price, not unit multiplication
    expect(first('compre 12 empanadas por 24 mil')?.draft).toMatchObject({
      kind: 'expense',
      amount: 24_000,
      category: 'Comida',
    })
  })

  test('splits chained expenses with clean titles, categories and dates', () => {
    const two = interpret('gaste 20 mil en almuerzo y 15 mil en uber')
    expect(two.steps).toHaveLength(2)
    expect(two.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 20_000,
      title: 'Almuerzo',
      category: 'Comida',
    })
    expect(two.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 15_000,
      title: 'Uber',
      category: 'Transporte',
    })

    const three = interpret('pague 120 mil de luz, 80 mil de agua y 90 mil de internet')
    expect(three.steps).toHaveLength(3)
    expect(three.steps?.map((s) => s.candidates[0]?.draft.amount)).toEqual([
      120_000, 80_000, 90_000,
    ])
    expect(three.steps?.map((s) => s.candidates[0]?.draft.title)).toEqual([
      'Luz',
      'Agua',
      'Internet',
    ])

    const twoDates = interpret('gaste 40 mil en rappi ayer y hoy 15 mil en bus')
    expect(twoDates.steps).toHaveLength(2)
    expect(twoDates.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      amount: 40_000,
      startDateISO: '2026-12-03',
      category: 'Comida',
    })
    expect(twoDates.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      amount: 15_000,
      startDateISO: '2026-12-04',
      category: 'Transporte',
    })
  })

  test('splits mixed chained intents without hijacking amounts or actions', () => {
    const incomeAndTransfer = interpret(
      'me pagaron la quincena de 2 millones y pase 500 mil a ahorros',
    )
    expect(incomeAndTransfer.steps).toHaveLength(2)
    expect(incomeAndTransfer.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 2_000_000,
      category: 'Ingresos',
    })
    expect(incomeAndTransfer.steps?.[1]?.parsed.handoff).toMatchObject({
      intent: 'transfer_pockets',
      prefill: { from: 'operating', amount: 500_000 },
    })

    const incomeAndExpense = interpret(
      'recibi 3 millones de sueldo y pague 1.5 millones de arriendo',
    )
    expect(incomeAndExpense.steps).toHaveLength(2)
    expect(incomeAndExpense.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      category: 'Ingresos',
    })
    expect(incomeAndExpense.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 1_500_000,
      category: 'Vivienda',
    })

    const actionAndQuery = interpret('pague el arriendo y dime cuanto me queda')
    expect(actionAndQuery.steps).toHaveLength(2)
    expect(actionAndQuery.steps?.[0]?.candidates[0]?.intent).toBe('mark_paid')
    expect(actionAndQuery.steps?.[1]?.parsed.intent).toBe('query_balance')
    expect(actionAndQuery.query?.kind).toBe('balance')
    expect(actionAndQuery.candidates[0]?.intent).toBe('mark_paid')
  })

  test('does not split single-operation phrases with bare amounts or spelled numbers', () => {
    expect(interpret('gaste 45 mil y 20 mil').steps).toBeUndefined()
    expect(interpret('gaste cuarenta y cinco mil en almuerzo').steps).toBeUndefined()
    expect(interpret('recibi 3 millones y medio de nomina').steps).toBeUndefined()
  })

  test('parses comma thousands separators in chained expenses (device case)', () => {
    const res = interpret('gasté 50,000 en galletas y luego gasté $75,000 en cajas')
    expect(res.steps).toHaveLength(2)
    expect(res.steps?.[0]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 50_000,
      title: 'Galletas',
      category: 'Comida',
    })
    expect(res.steps?.[1]?.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 75_000,
      title: 'Cajas',
    })
    expect(first('pague 1,200,000 de arriendo')?.draft.amount).toBe(1_200_000)
    expect(first('pague 1,750,000.50 de arriendo')?.draft.amount).toBe(1_750_001)
  })
})
