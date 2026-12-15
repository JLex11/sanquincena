import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../backup'
import { daysInTwelveMonthHorizon } from '../../format'
import { appendLedgerEntry } from '../../ledger'
import { projectCashFlow } from '../../projection'
import type { FinancialState, PocketId } from '../../types'
import { interpretChatMessage } from '../interpret'

const TODAY = '2026-12-04'

function setPocketBalance(state: FinancialState, pocketId: PocketId, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.balance = balance
}

function stateWithLedger() {
  let state = createEmptyFinancialState(TODAY)
  state.initialized = true
  setPocketBalance(state, 'operating', 1_000_000)
  setPocketBalance(state, 'remunerated', 500_000)
  state.ledger = []
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-02',
    recordedDateISO: '2026-12-02',
    amount: -45_000,
    pocketDeltas: { operating: -45_000 },
    title: 'Almuerzo',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-01',
    recordedDateISO: '2026-12-01',
    amount: 2_300_000,
    pocketDeltas: { operating: 2_300_000 },
    title: 'Salario',
    category: 'Ingresos',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-03',
    recordedDateISO: '2026-12-03',
    amount: -120_000,
    pocketDeltas: { remunerated: -120_000 },
    title: 'Café',
    category: 'Comida',
  })
  return state
}

function projectionFor(state: ReturnType<typeof stateWithLedger>) {
  return projectCashFlow(state, {
    startDateISO: TODAY,
    horizonDays: daysInTwelveMonthHorizon(TODAY),
  })
}

function interpret(text: string, state = stateWithLedger()) {
  return interpretChatMessage(text, {
    state,
    todayISO: TODAY,
    projection: projectionFor(state),
  })
}

describe('interpretChatMessage queries', () => {
  test('answers a paid expense query from the ledger', () => {
    const result = interpret('cuanto gaste este mes')
    expect(result.parsed.intent).toBe('query_movements')
    expect(result.query?.scope).toBe('paid')
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') {
      expect(result.answer.amount).toBe(165_000)
      expect(result.answer.scope).toBe('paid')
    }
  })

  test('answers income and net movement queries', () => {
    const income = interpret('cuanto ingrese este mes')
    expect(income.answer?.kind).toBe('metric')
    if (income.answer?.kind === 'metric') expect(income.answer.amount).toBe(2_300_000)

    const net = interpret('cuanto movi este mes')
    expect(net.answer?.kind).toBe('metric')
    if (net.answer?.kind === 'metric') expect(net.answer.amount).toBe(2_135_000)
  })

  test('answers balance, debts and receivables', () => {
    const state = stateWithLedger()
    state.debts.push({
      id: 'd1',
      name: 'Tarjeta',
      kind: 'credit_card',
      balance: 2_400_000,
      monthlyPayment: 450_000,
      annualRateEA: 0.28,
      cutoffDay: 20,
      paymentDay: 5,
      extraPayments: [],
      active: true,
    })
    state.receivables.push({
      id: 'r1',
      debtor: 'Laura',
      title: 'Almuerzo',
      amount: 350_000,
      expectedDateISO: '2026-12-20',
      includedInProjection: true,
      collected: false,
    })

    const balance = interpret('cuanto tengo', state)
    expect(balance.answer?.kind).toBe('metric')
    if (balance.answer?.kind === 'metric') expect(balance.answer.amount).toBe(1_500_000)

    const debts = interpret('cuanto debo', state)
    expect(debts.answer?.kind).toBe('debts')
    if (debts.answer?.kind === 'debts') expect(debts.answer.total).toBe(2_400_000)

    const receivables = interpret('me deben', state)
    expect(receivables.answer?.kind).toBe('receivables')
    if (receivables.answer?.kind === 'receivables') expect(receivables.answer.total).toBe(350_000)
  })

  test('answers breakdown by category and filters by pocket', () => {
    const breakdown = interpret('en que gaste este mes')
    expect(breakdown.answer?.kind).toBe('breakdown')
    if (breakdown.answer?.kind === 'breakdown') {
      expect(breakdown.answer.total).toBe(165_000)
      expect(breakdown.answer.rows.some((row) => row.label === 'Alimentación')).toBe(true)
    }

    const pocket = interpret('cuanto gaste en la remunerada')
    expect(pocket.query?.pocketId).toBe('remunerated')
    expect(pocket.answer?.kind).toBe('metric')
    if (pocket.answer?.kind === 'metric') expect(pocket.answer.amount).toBe(120_000)
  })

  test('filters by a user-named pocket', () => {
    let state = stateWithLedger()
    state.pockets.push({
      id: 'pk-1',
      name: 'Fondo viaje',
      balance: 0,
      rateEA: 0.12,
      createdAtISO: TODAY,
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-04',
      recordedDateISO: '2026-12-04',
      amount: -70_000,
      pocketDeltas: { 'pk-1': -70_000 },
      title: 'Hotel',
      category: 'Ocio',
    })

    const result = interpret('cuanto gaste en fondo viaje', state)
    expect(result.query?.pocketId).toBe('pk-1')
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') expect(result.answer.amount).toBe(70_000)
  })

  test('answers upcoming payments and projections', () => {
    const state = stateWithLedger()
    state.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 1_550_000,
      frequency: 'monthly',
      startDateISO: '2026-12-05',
      dayOfMonth: 5,
      pocketId: 'operating',
      category: 'Vivienda',
      active: true,
    })

    const upcoming = interpret('que pagos vienen', state)
    expect(upcoming.answer?.kind).toBe('events')
    if (upcoming.answer?.kind === 'events') {
      expect(upcoming.answer.events[0]?.title).toBe('Arriendo')
      expect(upcoming.answer.scope).toBe('registered')
    }

    const projection = interpret('como voy', state)
    expect(projection.answer?.kind).toBe('projection')
    if (projection.answer?.kind === 'projection') {
      expect(projection.answer.points.length).toBeGreaterThan(0)
      expect(projection.answer.endDateISO >= TODAY).toBe(true)
    }
  })

  test('answers what I have to pay this month with the full month', () => {
    const state = stateWithLedger()
    state.rules.push({
      id: 'internet',
      title: 'Internet',
      kind: 'expense',
      amount: 380_000,
      frequency: 'once',
      startDateISO: '2026-12-12',
      pocketId: 'operating',
      category: 'Servicios',
      active: true,
    })

    const result = interpret('cuanto tengo que pagar este mes', state)
    expect(result.query?.kind).toBe('upcoming')
    expect(result.answer?.kind).toBe('events')
    if (result.answer?.kind === 'events') {
      expect(result.answer.events.some((event) => event.title === 'Internet')).toBe(true)
      expect(result.answer.filter.period?.endISO).toBe('2026-12-31')
    }
  })

  test('shows pending registered money apart from the paid metric', () => {
    const state = stateWithLedger()
    state.rules.push({
      id: 'pending',
      title: 'Internet',
      kind: 'expense',
      amount: 380_000,
      frequency: 'once',
      startDateISO: '2026-12-03',
      pocketId: 'operating',
      category: 'Servicios',
      active: true,
    })

    const result = interpret('cuanto gaste este mes', state)
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') {
      expect(result.answer.amount).toBe(165_000)
      expect(result.answer.secondary?.amount).toBe(380_000)
      expect(result.answer.secondary?.label).toBe('Registrado sin pagar')
    }
  })

  test('keeps past-tense registration as a candidate with register-and-pay mode', () => {
    const result = interpret('gaste 50 mil en almuerzo')
    expect(result.parsed.intent).toBe('create_movement')
    expect(result.answer).toBeUndefined()
    const candidate = result.candidates[0]
    expect(candidate?.intent).toBe('create_movement')
    if (candidate?.intent === 'create_movement') {
      expect(candidate.registrationMode).toBe('register_and_pay')
    }
  })

  test('does not turn a payment commitment into a debt or movement query', () => {
    const result = interpret('tengo que pagar el arriendo')
    expect(result.parsed.intent).not.toBe('query_debts')
    expect(result.parsed.intent).not.toBe('query_movements')
  })

  test('answers a monthly trend query', () => {
    const result = interpret('tendencia de gastos')
    expect(result.parsed.intent).toBe('query_movements')
    expect(result.query?.kind).toBe('trend')
    expect(result.answer?.kind).toBe('trend')
    if (result.answer?.kind === 'trend') {
      expect(result.answer.months).toHaveLength(6)
      expect(result.answer.months[5]?.monthISO).toBe('2026-12')
      expect(result.answer.months[5]?.expense).toBe(165_000)
      expect(result.answer.months[0]?.expense).toBe(0)
    }
  })

  test('applies a follow-up period without losing scope or category', () => {
    let state = createEmptyFinancialState(TODAY)
    state.initialized = true
    state.ledger = []
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: -100_000,
      pocketDeltas: { operating: -100_000 },
      title: 'Mercado',
      category: 'Comida',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-11-10',
      recordedDateISO: '2026-11-10',
      amount: -80_000,
      pocketDeltas: { operating: -80_000 },
      title: 'Mercado',
      category: 'Comida',
    })

    const projection = projectionFor(state)
    const first = interpretChatMessage('cuanto gaste este mes en comida', {
      state,
      todayISO: TODAY,
      projection,
    })
    const follow = interpretChatMessage('y el mes pasado', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })

    expect(follow.query?.period?.id).toBe('last_month')
    expect(follow.query?.scope).toBe('paid')
    expect(follow.query?.category).toBe('Comida')
    expect(follow.followUp?.period?.id).toBe('last_month')
    expect(follow.answer?.kind).toBe('metric')
    if (follow.answer?.kind === 'metric') expect(follow.answer.amount).toBe(80_000)
  })

  test('patches category and scope while keeping the period', () => {
    let state = stateWithLedger()
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: -30_000,
      pocketDeltas: { operating: -30_000 },
      title: 'Taxi',
      category: 'Transporte',
    })

    const projection = projectionFor(state)
    const first = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    const transport = interpretChatMessage('y en transporte', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })
    expect(transport.query?.category).toBe('Transporte')
    expect(transport.query?.period?.id).toBe('this_month')

    const pending = interpretChatMessage('y los pendientes', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })
    expect(pending.query?.scope).toBe('registered')
    expect(pending.query?.period?.id).toBe('this_month')

    const income = interpretChatMessage('y los ingresos', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })
    expect(income.query?.movementKind).toBe('income')
    expect(income.answer?.kind).toBe('metric')
    if (income.answer?.kind === 'metric') expect(income.answer.amount).toBe(2_300_000)
  })

  test('answers a comparison follow-up with delta and percentage', () => {
    let state = createEmptyFinancialState(TODAY)
    state.initialized = true
    state.ledger = []
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: -100_000,
      pocketDeltas: { operating: -100_000 },
      title: 'Mercado',
      category: 'Comida',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-11-03',
      recordedDateISO: '2026-11-03',
      amount: -80_000,
      pocketDeltas: { operating: -80_000 },
      title: 'Mercado',
      category: 'Comida',
    })

    const projection = projectionFor(state)
    const first = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    const comparison = interpretChatMessage('comparalo con el mes anterior', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })

    expect(comparison.query?.compare).toBe('previous_period')
    expect(comparison.answer?.kind).toBe('comparison')
    if (comparison.answer?.kind === 'comparison') {
      expect(comparison.answer.current.amount).toBe(100_000)
      expect(comparison.answer.previous.amount).toBe(80_000)
      expect(comparison.answer.delta).toBe(20_000)
      expect(comparison.answer.deltaPercent).toBe(25)
      expect(comparison.answer.direction).toBe('up')
    }
  })

  test('lists movements for a follow-up without losing the period', () => {
    const state = stateWithLedger()
    const projection = projectionFor(state)
    const first = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    const events = interpretChatMessage('muestrame los movimientos', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })

    expect(events.query?.kind).toBe('events')
    expect(events.query?.period?.id).toBe('this_month')
    expect(events.answer?.kind).toBe('events')
    if (events.answer?.kind === 'events') {
      expect(events.answer.events.length).toBeGreaterThan(0)
      expect(events.answer.total).toBe(165_000)
      expect(events.answer.scope).toBe('paid')
    }
  })

  test('never turns a registration into a follow-up', () => {
    const state = stateWithLedger()
    const projection = projectionFor(state)
    const first = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    const result = interpretChatMessage('gaste 50 mil en almuerzo', {
      state,
      todayISO: TODAY,
      projection,
      lastQuery: first.query,
    })

    expect(result.followUp).toBeUndefined()
    expect(result.query).toBeUndefined()
    expect(result.answer).toBeUndefined()
    expect(result.parsed.intent).toBe('create_movement')
    expect(result.candidates.length).toBeGreaterThan(0)
    const created = result.candidates[0]
    expect(created?.intent).toBe('create_movement')
    if (created?.intent === 'create_movement') {
      expect(created.registrationMode).toBe('register_and_pay')
    }
  })

  test('uses yesterday for a past query', () => {
    const state = stateWithLedger()
    const yesterday = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: -20_000,
      pocketDeltas: { operating: -20_000 },
      title: 'Taxi',
      category: 'Transporte',
    })
    const result = interpret('cuanto gaste ayer', yesterday)
    expect(result.query?.period?.id).toBe('yesterday')
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') {
      expect(result.answer.amount).toBe(140_000)
    }
  })
})

describe('interpretChatMessage query references', () => {
  function twoMonthState() {
    let state = createEmptyFinancialState(TODAY)
    state.initialized = true
    state.ledger = []
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-02',
      recordedDateISO: '2026-12-02',
      amount: -100_000,
      pocketDeltas: { operating: -100_000 },
      title: 'Mercado diciembre',
      category: 'Comida',
    })
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-11-10',
      recordedDateISO: '2026-11-10',
      amount: -80_000,
      pocketDeltas: { operating: -80_000 },
      title: 'Mercado noviembre',
      category: 'Comida',
    })
    return state
  }

  function turns() {
    const state = twoMonthState()
    const projection = projectionFor(state)
    const november = interpretChatMessage('cuanto gaste en noviembre', {
      state,
      todayISO: TODAY,
      projection,
    })
    const december = interpretChatMessage('cuanto gaste este mes', {
      state,
      todayISO: TODAY,
      projection,
    })
    return { state, projection, november, december }
  }

  test('"vuelve a la anterior" answers the query two turns back', () => {
    const { state, projection, november, december } = turns()
    expect(november.answer?.kind).toBe('metric')
    expect(december.answer?.kind).toBe('metric')

    const result = interpretChatMessage('vuelve a la anterior', {
      state,
      todayISO: TODAY,
      projection,
      queryHistory: [december.query!, november.query!],
    })

    expect(result.reference).toBe('recall')
    expect(result.followUp).toBeUndefined()
    expect(result.query).toEqual(november.query)
    expect(result.parsed.query).toEqual(november.query)
    expect(result.candidates).toEqual([])
    expect(result.answer?.kind).toBe('metric')
    if (result.answer?.kind === 'metric') expect(result.answer.amount).toBe(80_000)
  })

  test('"muéstrame eso" lists the movements of the last query', () => {
    const { state, projection, december } = turns()

    const result = interpretChatMessage('muéstrame eso', {
      state,
      todayISO: TODAY,
      projection,
      queryHistory: [december.query!],
    })

    expect(result.reference).toBe('events')
    expect(result.query?.kind).toBe('events')
    expect(result.query?.period).toEqual(december.query?.period)
    expect(result.answer?.kind).toBe('events')
    if (result.answer?.kind === 'events') {
      expect(result.answer.events).toHaveLength(1)
      expect(result.answer.total).toBe(100_000)
    }
  })

  test('"compáralo con la anterior" compares the last two queries', () => {
    const { state, projection, november, december } = turns()

    const result = interpretChatMessage('compáralo con la anterior', {
      state,
      todayISO: TODAY,
      projection,
      queryHistory: [december.query!, november.query!],
    })

    expect(result.reference).toBe('compare_previous')
    expect(result.query).toEqual(december.query)
    expect(result.answer?.kind).toBe('comparison')
    if (result.answer?.kind === 'comparison') {
      expect(result.answer.current.amount).toBe(100_000)
      expect(result.answer.previous.amount).toBe(80_000)
      expect(result.answer.delta).toBe(20_000)
      expect(result.answer.deltaPercent).toBe(25)
      expect(result.answer.direction).toBe('up')
    }
  })

  test('a registration with history is still create_movement', () => {
    const { state, projection, december } = turns()

    const result = interpretChatMessage('gaste 50 mil en almuerzo', {
      state,
      todayISO: TODAY,
      projection,
      queryHistory: [december.query!],
    })

    expect(result.reference).toBeUndefined()
    expect(result.followUp).toBeUndefined()
    expect(result.answer).toBeUndefined()
    expect(result.parsed.intent).toBe('create_movement')
    const candidate = result.candidates[0]
    expect(candidate?.intent).toBe('create_movement')
    if (candidate?.intent === 'create_movement') {
      expect(candidate.registrationMode).toBe('register_and_pay')
    }
  })
})
