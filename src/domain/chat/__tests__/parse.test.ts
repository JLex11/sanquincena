import { describe, expect, test } from 'bun:test'
import { parseChatMessage } from '../parse'
import type { ParseResult } from '../types'

const TODAY = '2026-12-04'

function parse(input: string): ParseResult {
  return parseChatMessage(input, { todayISO: TODAY })
}

describe('parseChatMessage', () => {
  test('creates an expense draft with amount, category and defaults', () => {
    const result = parse('gaste 45 mil en almuerzo')

    expect(result.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(1)

    const candidate = result.candidates[0]!
    const draft = candidate.draft
    expect(draft.kind).toBe('expense')
    expect(draft.amount).toBe(45_000)
    expect(draft.title).toBe('Almuerzo')
    expect(draft.category).toBe('Comida')
    expect(draft.frequency).toBe('once')
    expect(draft.startDateISO).toBe(TODAY)
    expect(draft.pocketId).toBe('operating')
    expect(candidate.label).toBe('Gasto $45.000 · Almuerzo · hoy')
    expect(candidate.missing).toEqual([])
  })

  test('detects income from the kind marker and the salary category', () => {
    const result = parse('me llego el salario, 3 millones')

    expect(result.entities.kind?.kind).toBe('income')
    expect(result.candidates).toHaveLength(1)

    const draft = result.candidates[0]!.draft
    expect(draft.kind).toBe('income')
    expect(draft.amount).toBe(3_000_000)
    expect(draft.category).toBe('Ingresos')
    expect(draft.title).toBe('Salario')
    expect(draft.provenance.kind).toBe('explicit')
  })

  test('builds a monthly draft from a frequency marker', () => {
    const result = parse('todos los meses 120 mil de internet')
    const candidate = result.candidates[0]!

    expect(candidate.draft.frequency).toBe('monthly')
    expect(candidate.draft.amount).toBe(120_000)
    expect(candidate.draft.category).toBe('Servicios')
    expect(candidate.draft.title).toBe('Internet')
    expect(candidate.draft.dayOfMonth).toBe(4)
    expect(candidate.label.endsWith('mensual')).toBe(true)
  })

  test('keeps a short category as both title and category', () => {
    const draft = parse('metro 3200').candidates[0]!.draft

    expect(draft.amount).toBe(3200)
    expect(draft.title).toBe('Metro')
    expect(draft.category).toBe('Transporte')
  })

  test('offers both scales for an ambiguous bare amount', () => {
    const result = parse('50')

    expect(result.candidates).toHaveLength(2)
    expect(result.candidates[0]!.draft.amount).toBe(50_000)
    expect(result.candidates[1]!.draft.amount).toBe(50)
    expect(result.candidates.every((candidate) => candidate.draft.ambiguousAmount)).toBe(true)
  })

  test('reports the missing amount without dropping the draft', () => {
    const result = parse('pague el arriendo')

    expect(result.candidates).toHaveLength(1)
    const candidate = result.candidates[0]!
    expect(candidate.draft.amount).toBeUndefined()
    expect(candidate.draft.title).toBe('Arriendo')
    expect(candidate.draft.category).toBe('Vivienda')
    expect(candidate.missing).toContain('amount')
    expect(result.missing).toContain('amount')
  })

  test('builds a semimonthly draft from a quincenal marker', () => {
    // New contract: "quincenal" means twice a month, so the draft carries the
    // default payment days [15, 30] instead of a single day of month.
    const result = parse('cada quincena 120 mil de internet')
    const candidate = result.candidates[0]!

    expect(candidate.draft.frequency).toBe('semimonthly')
    expect(candidate.draft.semimonthlyDays).toEqual([15, 30])
    expect(candidate.draft.amount).toBe(120_000)
    expect(candidate.draft.title).toBe('Internet')
    expect(candidate.draft.category).toBe('Servicios')
    expect(candidate.label.endsWith('quincenal')).toBe(true)
  })

  test('parses weekly markers without leaking them into the title', () => {
    const result = parse('pago Netflix 45 mil cada semana')
    const draft = result.candidates[0]!.draft

    expect(draft.frequency).toBe('weekly')
    expect(draft.amount).toBe(45_000)
    expect(draft.title).toBe('Netflix')
    expect(draft.category).toBe('Ocio')
  })

  test('parses the weekly adverb and the every-7-days phrase', () => {
    expect(parse('mercado semanal 80 mil').candidates[0]!.draft).toMatchObject({
      frequency: 'weekly',
      amount: 80_000,
      title: 'Mercado',
    })
    expect(parse('gimnasio semanalmente 60 mil').candidates[0]!.draft.frequency).toBe('weekly')
    expect(parse('cada 7 dias 60 mil de internet').candidates[0]!.draft.frequency).toBe('weekly')
  })

  test('parses semimonthly markers with their default days', () => {
    const rent = parse('arriendo 800 mil quincenal').candidates[0]!.draft
    expect(rent).toMatchObject({
      frequency: 'semimonthly',
      semimonthlyDays: [15, 30],
      amount: 800_000,
      title: 'Arriendo',
      category: 'Vivienda',
    })
    expect(parse('cada 15 dias').entities.frequencies.map((item) => item.frequency)).toEqual([
      'semimonthly',
    ])
    expect(parse('aporte quincenalmente 200 mil').candidates[0]!.draft.frequency).toBe(
      'semimonthly',
    )
    expect(parse('aporte quincenalmente 200 mil').candidates[0]!.draft.semimonthlyDays).toEqual([
      15, 30,
    ])
  })

  test('parses biweekly markers', () => {
    // Every two weeks stays biweekly and never receives semimonthly days.
    expect(parse('cada 14 dias').entities.frequencies.map((item) => item.frequency)).toEqual([
      'biweekly',
    ])
    expect(parse('cada dos semanas').entities.frequencies.map((item) => item.frequency)).toEqual([
      'biweekly',
    ])
    const internet = parse('cada dos semanas 120 mil de internet').candidates[0]!.draft
    expect(internet).toMatchObject({
      frequency: 'biweekly',
      amount: 120_000,
      title: 'Internet',
      category: 'Servicios',
    })
    expect(internet.semimonthlyDays).toBeUndefined()
  })

  test('keeps a weekly phrase from swallowing the title and amount', () => {
    const draft = parse('mercado del barrio cada semana 80 mil').candidates[0]!.draft

    expect(draft).toMatchObject({
      frequency: 'weekly',
      amount: 80_000,
      title: 'Mercado del barrio',
      category: 'Comida',
    })
  })

  test('does not create candidates for a query', () => {
    const result = parse('cuanto gaste este mes')

    expect(result.intent).toBe('query_movements')
    expect(result.candidates).toEqual([])
    expect(result.missing).toEqual([])
  })

  test('detects a transfer and its destination pocket', () => {
    const result = parse('pase 200 mil a la remunerada')

    expect(result.intent).toBe('transfer_pockets')
    expect(result.entities.pockets[0]?.pocketId).toBe('remunerated')
    expect(result.candidates).toEqual([])
  })

  test('does not read the day inside an amount as the date', () => {
    const draft = parse('gaste 45 mil el sabado').candidates[0]!.draft

    expect(draft.amount).toBe(45_000)
    expect(draft.startDateISO).toBe('2026-12-05')
  })

  test('removes the recording verbs and noise words from the title', () => {
    const draft = parse('registra un gasto de 45 mil en almuerzo').candidates[0]!.draft

    expect(draft.title).toBe('Almuerzo')
    expect(draft.amount).toBe(45_000)
  })

  test('drops the day of a written date from the amounts', () => {
    const result = parse('30 de noviembre 45 mil en regalos')
    const draft = result.candidates[0]!.draft

    expect(draft.startDateISO).toBe('2026-11-30')
    expect(draft.amount).toBe(45_000)
    expect(draft.title).not.toBe('30')
    expect(draft.title).toBe('Regalos')
  })

  test('offers expense and income alternatives until the verb is explicit', () => {
    const ambiguousKind = parse('45 mil')
    expect(ambiguousKind.candidates.map((candidate) => candidate.draft.kind)).toEqual([
      'expense',
      'income',
    ])
    expect(ambiguousKind.candidates.map((candidate) => candidate.draft.amount)).toEqual([
      45_000, 45_000,
    ])

    const explicitExpense = parse('gaste 45 mil')
    expect(explicitExpense.candidates).toHaveLength(1)
    expect(explicitExpense.candidates[0]?.draft.kind).toBe('expense')

    const explicitIncome = parse('me llego el salario 3 millones')
    expect(explicitIncome.candidates).toHaveLength(1)
    expect(explicitIncome.candidates[0]?.draft.kind).toBe('income')
  })

  test('uses the category as a kind signal', () => {
    const expense = parse('mercado 80 mil')
    expect(expense.candidates.map((candidate) => candidate.draft.kind)).toEqual(['expense'])

    const income = parse('prima 2 millones')
    expect(income.candidates.map((candidate) => candidate.draft.kind)).toEqual(['income'])
  })

  test('an ambiguous scale resolves before offering the opposite kind', () => {
    const result = parse('50')
    expect(result.candidates).toHaveLength(2)
    expect(result.candidates.map((candidate) => candidate.draft.kind)).toEqual([
      'expense',
      'expense',
    ])
    expect(result.candidates.map((candidate) => candidate.draft.amount)).toEqual([50_000, 50])
  })

  test('repairs glued words and amounts before parsing', () => {
    const gluedExpense = parse('gaste45milenalmuerzo')
    expect(gluedExpense.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      title: 'Almuerzo',
      category: 'Comida',
    })

    const gluedRent = parse('pagueelarriendo')
    expect(gluedRent.candidates[0]?.draft).toMatchObject({
      title: 'Arriendo',
      category: 'Vivienda',
    })

    const gluedFrequency = parse('todoslosmeses120mildeinternet')
    expect(gluedFrequency.candidates[0]?.draft).toMatchObject({
      amount: 120_000,
      title: 'Internet',
      category: 'Servicios',
      frequency: 'monthly',
    })

    const gluedIncome = parse('mellegosalario3millones')
    expect(gluedIncome.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
      title: 'Salario',
    })
  })

  test('tolerates common verb typos', () => {
    const typoExpense = parse('gase 45 mil en almuerzo')
    expect(typoExpense.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      amount: 45_000,
      title: 'Almuerzo',
    })

    const typoRent = parse('paguue el arriendo')
    expect(typoRent.candidates[0]?.draft).toMatchObject({
      kind: 'expense',
      title: 'Arriendo',
    })

    const typoIncome = parse('recivi 3 millones')
    expect(typoIncome.candidates[0]?.draft).toMatchObject({
      kind: 'income',
      amount: 3_000_000,
    })
  })

  test('does not turn a category word into a verb', () => {
    const result = parse('casa 45 mil')
    expect(result.candidates[0]?.draft.kind).toBe('expense')
    expect(result.candidates[0]?.draft.category).toBe('Vivienda')
  })

  test('recovers long category typos while keeping the typed title', () => {
    const result = parse('almuerso 45 mil')
    expect(result.candidates[0]?.draft).toMatchObject({
      amount: 45_000,
      title: 'Almuerso',
      category: 'Comida',
    })
  })

  test('does not invent a category for an unknown place', () => {
    const result = parse('playa 45 mil')
    expect(result.candidates[0]?.draft.category).toBeUndefined()
    expect(result.candidates[0]?.draft.title).toBe('Playa')
  })

  test('offers the other explicit amounts as alternatives instead of summing them', () => {
    const result = parse('gaste 45 mil y 20 mil')
    expect(result.candidates.map((candidate) => candidate.draft.amount)).toEqual([45_000, 20_000])
  })

  test('returns unknown for empty input', () => {
    const result = parse('')

    expect(result.intent).toBe('unknown')
    expect(result.confidence).toBe(0)
    expect(result.candidates).toEqual([])
  })

  test('keeps internal stopwords in a multi-word title', () => {
    const draft = parse('mercado del barrio 80 mil').candidates[0]!.draft

    expect(draft.title).toBe('Mercado del barrio')
    expect(draft.category).toBe('Comida')
    expect(draft.amount).toBe(80_000)
  })
})

describe('parseChatMessage · handoffs', () => {
  test('builds a debt handoff with the name and balance', () => {
    const result = parse('deuda 2 millones de la tarjeta Nu')
    const handoff = result.handoff

    expect(result.intent).toBe('create_debt')
    expect(result.candidates).toEqual([])
    if (handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(handoff.prefill.balance).toBe(2_000_000)
    expect(handoff.prefill.name).toBe('Tarjeta nu')
    expect(handoff.label).toContain('$2.000.000')
  })

  test('builds a receivable handoff with amount and debtor', () => {
    const result = parse('presté 350 mil a Laura')
    const handoff = result.handoff

    expect(result.intent).toBe('create_receivable')
    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill.amount).toBe(350_000)
    expect(handoff.prefill.debtor).toBe('Laura')
    expect(handoff.prefill.expectedDateISO).toBeUndefined()
  })

  test('builds a receivable handoff with the date the user mentions', () => {
    const result = parse('presté 350 mil el 20 de diciembre')
    const handoff = result.handoff

    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill.amount).toBe(350_000)
    expect(handoff.prefill.expectedDateISO).toBe('2026-12-20')
  })

  test('builds a transfer handoff from the operating pocket', () => {
    const result = parse('pasa 200 mil a la remunerada')
    const handoff = result.handoff

    expect(result.intent).toBe('transfer_pockets')
    if (handoff?.intent !== 'transfer_pockets') throw new Error('expected a transfer handoff')
    expect(handoff.prefill).toEqual({ from: 'operating', to: 'remunerated', amount: 200_000 })
    expect(handoff.label).toBe('Transferencia $200.000 · Operativa → Remunerado')
  })

  test('builds a transfer handoff from the remunerated pocket', () => {
    const result = parse('saca 100 mil de la remunerada')
    const handoff = result.handoff

    expect(result.intent).toBe('transfer_pockets')
    if (handoff?.intent !== 'transfer_pockets') throw new Error('expected a transfer handoff')
    expect(handoff.prefill.from).toBe('remunerated')
    expect(handoff.prefill.amount).toBe(100_000)
  })

  test('keeps movement drafts without a handoff', () => {
    const result = parse('gasté 50 mil en almuerzo')

    expect(result.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(1)
    expect(result.handoff).toBeUndefined()
  })

  test('does not build a handoff for a payment commitment', () => {
    const result = parse('tengo que pagar el arriendo')

    expect(result.handoff).toBeUndefined()
  })

  test('does not build a handoff for an amount-less debt mention', () => {
    const result = parse('nueva deuda')

    expect(result.intent).toBe('create_movement')
    expect(result.handoff).toBeUndefined()
  })

  test('builds a debt handoff from "debo" with the card name', () => {
    const result = parse('debo 2 millones de la tarjeta Nu')
    const handoff = result.handoff

    expect(result.intent).toBe('create_debt')
    if (handoff?.intent !== 'create_debt') throw new Error('expected a debt handoff')
    expect(handoff.prefill.balance).toBe(2_000_000)
    expect(handoff.prefill.name).toBe('Tarjeta nu')
    expect(handoff.label).toBe('Deuda $2.000.000 · Tarjeta nu')
  })

  test('builds a receivable handoff from "me deben" without a debtor', () => {
    const result = parse('me deben 350 mil')
    const handoff = result.handoff

    expect(result.intent).toBe('create_receivable')
    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill).toEqual({ amount: 350_000 })
  })

  test('builds a receivable handoff with the name between the verb and the amount', () => {
    const result = parse('me debe Laura 350 mil')
    const handoff = result.handoff

    expect(result.intent).toBe('create_receivable')
    if (handoff?.intent !== 'create_receivable') throw new Error('expected a receivable handoff')
    expect(handoff.prefill).toEqual({ debtor: 'Laura', amount: 350_000 })
  })

  test('keeps "cuanto me deben" as a query without a handoff', () => {
    const result = parse('cuanto me deben')

    expect(result.intent).toBe('query_receivables')
    expect(result.handoff).toBeUndefined()
  })

  test('keeps a past card payment as a movement without a handoff', () => {
    const result = parse('pague la tarjeta 500 mil')

    expect(result.intent).toBe('create_movement')
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]?.draft.amount).toBe(500_000)
    expect(result.handoff).toBeUndefined()
  })

  test('builds a transfer handoff from "ahorra"', () => {
    const result = parse('ahorra 200 mil')
    const handoff = result.handoff

    expect(result.intent).toBe('transfer_pockets')
    if (handoff?.intent !== 'transfer_pockets') throw new Error('expected a transfer handoff')
    expect(handoff.prefill).toEqual({ from: 'operating', to: 'remunerated', amount: 200_000 })
  })

  test('resolves a user-named destination pocket from the active pockets', () => {
    const pockets = [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: 0,
        rateEA: 0,
        system: true,
        createdAtISO: TODAY,
      },
      {
        id: 'pk-1',
        name: 'Ahorro viaje',
        balance: 0,
        rateEA: 0.12,
        createdAtISO: TODAY,
      },
    ]
    const result = parseChatMessage('pasa 200 mil a ahorro viaje', { todayISO: TODAY, pockets })
    const handoff = result.handoff

    expect(result.intent).toBe('transfer_pockets')
    expect(result.entities.pockets[0]?.pocketId).toBe('pk-1')
    if (handoff?.intent !== 'transfer_pockets') throw new Error('expected a transfer handoff')
    expect(handoff.prefill).toEqual({ from: 'operating', to: 'pk-1', amount: 200_000 })
    expect(handoff.label).toBe('Transferencia $200.000 · Cuenta operativa → Ahorro viaje')
  })
})
