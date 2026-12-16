import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { createPocketTransfer } from '../../../pocketTransfer'
import { projectCashFlow } from '../../../projection'
import type { FinancialState, PocketId, ProjectionResult } from '../../../types'
import { interpretChatMessage, isConditionalStepText, warmChatEngine } from '../../interpret'
import { parseChatMessage } from '../../parse'
import type { ParsedEntities } from '../../types'
import { buildAnswer, buildBoundAnswer } from '../engine'
import { parseFollowUp } from '../followUp'
import { buildQueryLedger, timelineEventsByMonth, timelineEventsInRange } from '../ledger'
import { parseQuerySpec } from '../parseQuery'
import { parseQueryPeriod } from '../period'
import type { QueryPeriod, QuerySpec } from '../types'

const TODAY = '2026-12-04'

function emptyState(): FinancialState {
  const state = createEmptyFinancialState(TODAY)
  state.initialized = true
  return state
}

function setBalance(state: FinancialState, pocketId: PocketId, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error('Missing pocket ' + pocketId)
  pocket.balance = balance
}

function addExpense(
  state: FinancialState,
  amount: number,
  dateISO = '2026-12-02',
  title = 'Gasto',
): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount: -amount,
    pocketDeltas: { operating: -amount },
    title,
    category: 'Comida',
  })
}

function addIncome(state: FinancialState, amount: number, dateISO = '2026-12-01'): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    pocketDeltas: { operating: amount },
    title: 'Ingreso',
    category: 'Ingresos',
  })
}

function projectionFor(state: FinancialState): ProjectionResult {
  return projectCashFlow(state, { startDateISO: TODAY, horizonDays: 60 })
}

describe('payday periods in chat', () => {
  const paid = addExpense(
    addExpense(emptyState(), 18000, '2026-11-30', 'Comida'),
    20000,
    '2026-12-14',
    'Taxi',
  )
  const ask = (text: string, todayISO: string, state = paid, lastQuery?: QuerySpec) =>
    interpretChatMessage(text, {
      todayISO,
      state,
      payCycleDays: [15, 30],
      lastQuery,
      projection: projectionFor(state),
    })
  test('manual cycle crosses the month and starts fresh on payday', () => {
    expect(ask('cómo voy este mes', '2026-12-15').answer).toMatchObject({
      detail: { spent: 20000 },
    })
    expect(ask('cómo voy este ciclo', '2026-12-15').answer).toMatchObject({ detail: { spent: 0 } })
    const current = ask('cuánto gasté esta quincena', '2026-12-14')
    expect(current.answer).toMatchObject({
      amount: 38000,
      filter: { period: { startISO: '2026-11-30', endISO: '2026-12-14' } },
    })
    const newCycle = ask('cuánto gasté esta quincena', '2026-12-15')
    const projection = projectionFor(paid)
    expect(
      buildBoundAnswer(current.query!, paid, '2026-12-15', projection, { payCycleDays: [15, 30] }),
    ).toMatchObject({ amount: 38000 })
    const raw = parseChatMessage('cuánto gasté esta quincena', { todayISO: '2026-12-14' }).query!
    expect(
      buildAnswer(raw, paid, '2026-12-14', projection, { payCycleDays: [15, 30] }),
    ).toMatchObject({ amount: 38000 })
    expect(
      ask('Comparar con el período anterior', '2026-12-15', paid, newCycle.query).query
        ?.comparePeriod,
    ).toMatchObject({ startISO: '2026-11-30', endISO: '2026-12-14' })
    expect(newCycle.query?.period).toMatchObject({ startISO: '2026-12-15', endISO: '2026-12-15' })
    expect(newCycle.answer?.kind).toBe('clarify')
    expect(newCycle.answer).toMatchObject({
      suggestions: [
        { label: 'Incluir pendientes' },
        { label: 'Período anterior', patch: { period: { id: 'last_semimonth' } } },
      ],
    })
    expect(ask('¿y la anterior?', '2026-12-15', paid, newCycle.query).answer).toMatchObject({
      amount: 38000,
    })
    expect(
      ask('cuánto gasté esta quincena vs la pasada', '2026-12-15').query?.comparePeriod,
    ).toMatchObject({ startISO: '2026-11-30', endISO: '2026-12-14' })
  })
  test('detected salary overrides manual dates on both sides of confirmation', () => {
    const state = addExpense(
      addExpense(emptyState(), 20000, '2026-12-14', 'Taxi'),
      1000,
      '2026-12-18',
    )
    state.rules.push({
      id: 'salary',
      title: 'Salario',
      kind: 'income',
      frequency: 'semimonthly',
      semimonthlyDays: [3, 18],
      amount: 900000,
      pocketId: 'operating',
      category: 'Nómina',
      active: true,
      startDateISO: '2026-11-03',
    })
    for (const confirmed of [false, true]) {
      state.paidOccurrenceKeys['salary:2026-12-18'] = confirmed
      expect(ask('cuánto gasté esta quincena', '2026-12-18', state).answer).toMatchObject({
        amount: 1000,
      })
      expect(ask('cuánto gasté la quincena pasada', '2026-12-18', state).answer).toMatchObject({
        amount: 20000,
      })
      expect(
        ask('qué pagos vienen esta quincena', '2026-12-18', state).query?.period,
      ).toMatchObject({ startISO: '2026-12-18', endISO: '2027-01-02' })
    }
  })
  test('explicit halves stay calendar based, even on the 15th', () => {
    expect(ask('cuánto gasté del 1 al 15', '2026-12-15').answer).toMatchObject({ amount: 20000 })
    expect(ask('cuánto gasté del 16 a fin de mes', '2026-02-22').query).toMatchObject({
      kind: 'movements',
      period: { startISO: '2026-02-16', endISO: '2026-02-28' },
    })
    expect(ask('qué pagos vienen esta quincena', '2026-12-15').query?.period?.endISO).toBe(
      '2026-12-29',
    )
  })
})

function entitiesFor(text: string): ParsedEntities {
  return parseChatMessage(text, { todayISO: TODAY }).entities
}

function specFor(text: string): QuerySpec {
  const parsed = parseQuerySpec(text, entitiesFor(text), TODAY)
  expect(parsed).not.toBeNull()
  return parsed as QuerySpec
}

function decemberPeriod(): QueryPeriod {
  return {
    id: 'this_month',
    startISO: '2026-12-01',
    endISO: TODAY,
    label: 'Diciembre',
    direction: 'current',
  }
}

describe('safe_to_spend', () => {
  test('a named account cannot spend other balances or exceed the global allowance', () => {
    const state = emptyState()
    setBalance(state, 'operating', -755000)
    setBalance(state, 'remunerated', 4200000)
    state.pockets.find((p) => p.id === 'remunerated')!.name = 'Nequi'
    state.liquidityFloor = 100000
    const projection = projectionFor(state)
    const ask = (pocketId: string) =>
      buildAnswer({ kind: 'safe_to_spend', pocketId }, state, TODAY, projection)
    expect(ask('operating')).toMatchObject({ title: 'Faltante', amount: -755000 })
    expect(ask('remunerated')).toMatchObject({ amount: 3345000 })
    expect(ask('missing').kind).toBe('clarify')
    expect(
      interpretChatMessage('cuánto puedo gastar en Nequi', { state, todayISO: TODAY, projection })
        .answer,
    ).toMatchObject({ amount: 3345000, filter: { pocketId: 'remunerated' } })
  })
  const phrases = [
    'cuanto me queda libre hoy',
    'cuanto me queda pa gastar',
    'cuanto puedo gastar hoy',
    'cuanta plata libre tengo',
    'cuanto tengo disponible hoy',
    'saldo disponible',
    'cuanto tengo disponible',
    'cuanto me queda disponible',
  ]
  for (const phrase of phrases) {
    test('reads as safe_to_spend: ' + phrase, () => {
      expect(specFor(phrase).kind).toBe('safe_to_spend')
    })
  }

  test('answers with real available money minus goals, floor and commitments', () => {
    const state = emptyState()
    setBalance(state, 'operating', 1_000_000)
    setBalance(state, 'remunerated', 0)
    state.liquidityFloor = 100_000
    const answer = buildAnswer({ kind: 'safe_to_spend' }, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Disponible para gastar')
    expect(answer.amount).toBe(900_000)
    expect(answer.secondary).toBeUndefined()
    expect(answer.caption).toContain('Estimación')
    expect(answer.detail).toEqual({
      kind: 'available',
      rows: [
        { label: 'Saldo actual', amount: 1_000_000 },
        { label: 'Reserva', amount: -100_000 },
      ],
    })
  })

  test('saldo, disponible, gasto diario y saldo previsto responden a preguntas distintas', () => {
    const state = emptyState()
    setBalance(state, 'operating', 332_000)
    state.liquidityFloor = 80_000
    const projection = projectionFor(state)
    const ask = (text: string, day: number) =>
      buildAnswer(specFor(text), state, TODAY, projection, { payCycleDays: [day] })
    expect(ask('saldo actual', 15)).toMatchObject({ kind: 'metric', amount: 332_000 })
    expect(ask('saldo disponible', 15)).toMatchObject({
      kind: 'metric',
      amount: 252_000,
      secondary: { amount: 22_909 },
    })
    expect(ask('cuanto puedo gastar hoy', 15)).toMatchObject({
      kind: 'metric',
      amount: 22_909,
      secondary: { amount: 252_000 },
    })
    expect(ask('saldo previsto', 15).kind).toBe('projection')
    expect(ask('¿Cuánto puedo gastar ahora?', 15)).toEqual(ask('cuanto puedo gastar hoy', 15))
    const tomorrow = ask('saldo disponible', 5)
    if (tomorrow.kind !== 'metric') throw new Error('Expected metric')
    expect(tomorrow.secondary).toBeUndefined()
    expect(tomorrow.caption).toBe('Para hoy')
  })
})

describe('balance por bolsillo', () => {
  test('returns only the requested pocket balance', () => {
    const state = emptyState()
    setBalance(state, 'operating', 800_000)
    setBalance(state, 'remunerated', 250_000)
    const answer = buildAnswer(
      { kind: 'balance', pocketId: 'remunerated' },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Saldo actual')
    expect(answer.amount).toBe(250_000)
    expect(answer.filter.pocketId).toBe('remunerated')
  })

  test('without pocketId keeps the global total', () => {
    const state = emptyState()
    setBalance(state, 'operating', 800_000)
    setBalance(state, 'remunerated', 250_000)
    const answer = buildAnswer({ kind: 'balance' }, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(1_050_000)
  })
})

describe('neto no silencioso', () => {
  test('movements without direction clarifies instead of netting silently', () => {
    let state = emptyState()
    state = addExpense(state, 200_000)
    state = addIncome(state, 50_000)
    const answer = buildAnswer(
      { kind: 'movements', period: decemberPeriod() },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    const labels = answer.suggestions.map((suggestion) => suggestion.label)
    expect(labels).toContain('Gastos')
    expect(labels).toContain('Ingresos')
  })

  test('explicit net still returns the signed figure', () => {
    let state = emptyState()
    state = addExpense(state, 200_000)
    state = addIncome(state, 50_000)
    const answer = buildAnswer(
      { kind: 'movements', period: decemberPeriod(), explicitNet: true },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(-150_000)
  })

  test('parser expands movement verbs: llevo / devo', () => {
    expect(specFor('cuanto llevo gastado este mes').movementKind).toBe('expense')
    expect(specFor('cuanto devo este mes').kind).toBe('debts')
  })
})

describe('periodos nuevos', () => {
  test('esta quincena (primera mitad)', () => {
    const period = parseQueryPeriod('gastos de esta quincena', TODAY)
    expect(period?.startISO).toBe('2026-12-01')
    expect(period?.endISO).toBe(TODAY)
    expect(period?.label).toBe('Esta quincena')
  })

  test('esta quincena (segunda mitad)', () => {
    const period = parseQueryPeriod('gastos de esta quincena', '2026-12-20')
    expect(period?.startISO).toBe('2026-12-16')
    expect(period?.endISO).toBe('2026-12-20')
  })

  test('la quincena pasada', () => {
    const period = parseQueryPeriod('gastos de la quincena pasada', TODAY)
    expect(period?.startISO).toBe('2026-11-16')
    expect(period?.endISO).toBe('2026-11-30')
  })

  test('fin de semana pasado', () => {
    const period = parseQueryPeriod('gastos del fin de semana pasado', TODAY)
    expect(period?.startISO).toBe('2026-11-28')
    expect(period?.endISO).toBe('2026-11-29')
  })

  test('desde el lunes', () => {
    const period = parseQueryPeriod('gastos desde el lunes', TODAY)
    expect(period?.startISO).toBe('2026-11-30')
    expect(period?.endISO).toBe(TODAY)
  })

  test('mes antepasado y proximo mes', () => {
    const beforeLast = parseQueryPeriod('gastos del mes antepasado', TODAY)
    expect(beforeLast?.startISO).toBe('2026-10-01')
    expect(beforeLast?.endISO).toBe('2026-10-31')
    const nextMonth = parseQueryPeriod('pagos del proximo mes', TODAY)
    expect(nextMonth?.startISO).toBe('2027-01-01')
    expect(nextMonth?.endISO).toBe('2027-01-31')
  })

  test('semana que viene', () => {
    const period = parseQueryPeriod('pagos de la semana que viene', TODAY)
    expect(period?.startISO).toBe('2026-12-07')
    expect(period?.endISO).toBe('2026-12-13')
  })

  test('mes nombrado del ano pasado', () => {
    const period = parseQueryPeriod('gastos de marzo del ano pasado', TODAY)
    expect(period?.startISO).toBe('2025-03-01')
    expect(period?.endISO).toBe('2025-03-31')
    expect(period?.label).toBe('Marzo 2025')
  })

  test('upcoming weeks are not truncated at today', () => {
    const spec = parseQuerySpec(
      'que pagos vienen esta semana',
      entitiesFor('que pagos vienen esta semana'),
      '2026-12-02',
    )
    expect(spec?.kind).toBe('upcoming')
    expect(spec?.period?.endISO).toBe('2026-12-06')
  })
})

describe('comparaciones y medidas', () => {
  test('ayer vs hoy', () => {
    const spec = specFor('cuanto gaste ayer vs hoy')
    expect(spec.period?.startISO).toBe('2026-12-03')
    expect(spec.comparePeriod?.startISO).toBe(TODAY)
    expect(spec.comparePeriod?.endISO).toBe(TODAY)
  })

  test('marzo vs febrero', () => {
    const spec = specFor('gastos de marzo vs febrero')
    expect(spec.period?.startISO).toBe('2026-03-01')
    expect(spec.comparePeriod?.startISO).toBe('2026-02-01')
    expect(spec.comparePeriod?.endISO).toBe('2026-02-28')
  })

  test('esta quincena vs la pasada', () => {
    const spec = specFor('cuanto gaste esta quincena vs la pasada')
    expect(spec.period?.label).toBe('Esta quincena')
    expect(spec.comparePeriod?.startISO).toBe('2026-11-16')
    expect(spec.comparePeriod?.endISO).toBe('2026-11-30')
  })

  test('comparison answers through the engine', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-03', 'Ayer')
    state = addExpense(state, 40_000, TODAY, 'Hoy')
    const spec = specFor('cuanto gaste ayer vs hoy')
    const answer = buildAnswer(spec, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.current.amount).toBe(100_000)
    expect(answer.previous.amount).toBe(40_000)
    expect(answer.delta).toBe(60_000)
  })

  test('follow-up against a named month sets comparePeriod', () => {
    const lastQuery: QuerySpec = {
      kind: 'movements',
      movementKind: 'expense',
      period: decemberPeriod(),
    }
    const patch = parseFollowUp('comparalo con enero', lastQuery, TODAY)
    expect(patch?.comparePeriod?.startISO).toBe('2026-01-01')
    expect(patch?.comparePeriod?.endISO).toBe('2026-01-31')
    expect(patch?.period).toBeUndefined()
  })

  test('ahorro sums transfers to goal pockets', () => {
    let state = emptyState()
    setBalance(state, 'operating', 500_000)
    state.goals = [
      {
        id: 'goal-1',
        title: 'Viaje',
        targetAmount: 1_000_000,
        pocketId: 'remunerated',
        createdAtISO: '2026-01-01',
        status: 'active',
      },
    ]
    const transfer = createPocketTransfer(
      state,
      { from: 'operating', to: 'remunerated', amount: 150_000, dateISO: '2026-12-02' },
      'tr-ahorro',
      '2026-12-02',
    )
    expect(transfer.ok).toBe(true)
    if (!transfer.ok) return
    state = transfer.state
    const spec = specFor('cuanto ahorre este mes')
    expect(spec.measure).toBe('savings')
    const answer = buildAnswer(spec, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Ahorro')
    expect(answer.amount).toBe(150_000)
  })

  test('promedio diario divides by the elapsed days', () => {
    let state = emptyState()
    state = addExpense(state, 160_000, '2026-12-02')
    const spec = specFor('cual es mi promedio diario de gastos este mes')
    expect(spec.measure).toBe('average_daily')
    const answer = buildAnswer(spec, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Promedio diario')
    expect(answer.amount).toBe(40_000)
    expect(answer.secondary?.amount).toBe(160_000)
  })

  test('gasto mas grande returns the largest expense', () => {
    let state = emptyState()
    state = addExpense(state, 50_000, '2026-12-01', 'Bus')
    state = addExpense(state, 220_000, '2026-12-02', 'Mercado grande')
    const spec = specFor('cual fue mi gasto mas grande este mes')
    expect(spec.measure).toBe('largest_expense')
    const answer = buildAnswer(spec, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Gasto más grande')
    expect(answer.amount).toBe(220_000)
    expect(answer.caption).toContain('Mercado grande')
  })

  test('cuando me pagan resolves to upcoming income', () => {
    const spec = specFor('cuando me pagan el sueldo')
    expect(spec.kind).toBe('upcoming')
    expect(spec.movementKind).toBe('income')
  })
})

describe('typos tolerados', () => {
  test('cunto / cmo / devo / q', () => {
    expect(specFor('cunto gaste este mes').movementKind).toBe('expense')
    expect(specFor('cmo voy a fin de mes').kind).toBe('projection')
    expect(specFor('cuanto devo').kind).toBe('debts')
    expect(specFor('q pagos vienen').kind).toBe('upcoming')
  })
})

describe('indice WeakMap de timelineEvents', () => {
  test('buckets by month and reuses the same index instance', () => {
    const state = emptyState()
    state.rules = [
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 80_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 10,
        pocketId: 'operating',
        category: 'Vivienda',
        active: true,
      },
    ]
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 120 })
    const first = timelineEventsByMonth(projection)
    const second = timelineEventsByMonth(projection)
    expect(second).toBe(first)
    expect(first.get('2026-12')?.length).toBeGreaterThan(0)
    const inRange = timelineEventsInRange(projection, '2026-12-01', '2026-12-31')
    expect(inRange.length).toBe(first.get('2026-12')?.length ?? -1)
    for (const event of inRange) {
      expect(event.scheduledDateISO >= '2026-12-01').toBe(true)
      expect(event.scheduledDateISO <= '2026-12-31').toBe(true)
    }
  })

  test('registered ledger matches the indexed range', () => {
    const state = emptyState()
    state.rules = [
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 80_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 10,
        pocketId: 'operating',
        category: 'Vivienda',
        active: true,
      },
    ]
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 120 })
    const ledger = buildQueryLedger(
      state,
      '2026-12-01',
      '2026-12-31',
      'registered',
      TODAY,
      projection,
    )
    expect(ledger.entries.length).toBeGreaterThan(0)
    for (const entry of ledger.entries) {
      expect(entry.dateISO >= '2026-12-01').toBe(true)
      expect(entry.dateISO <= '2026-12-31').toBe(true)
    }
  })
})

describe('interpret: condicionales, dedupe y warmup', () => {
  test('conditional steps never emit confirmable candidates', () => {
    expect(isConditionalStepText('si gasto 50000 manana')).toBe(true)
    expect(isConditionalStepText('si pago el arriendo')).toBe(true)
    expect(isConditionalStepText('voy a poder pagar esto')).toBe(true)
    const state = emptyState()
    const result = interpretChatMessage('si gasto 50000 en comida manana que pasa', {
      state,
      todayISO: TODAY,
    })
    expect(result.candidates).toHaveLength(0)
  })

  test('explicitly repeated movements keep both steps', () => {
    const state = emptyState()
    const result = interpretChatMessage('gaste 50000 en comida y gaste 50000 en comida', {
      state,
      todayISO: TODAY,
    })
    // Review Ola 1: a movement written out twice by the user is legitimate
    // and must not be deduplicated away.
    expect(result.steps).toHaveLength(2)
    expect(result.candidates.map((candidate) => candidate.draft.amount)).toEqual([50_000, 50_000])
  })

  test('warmChatEngine does not throw cold or warm', () => {
    expect(() => warmChatEngine(TODAY)).not.toThrow()
    expect(() => warmChatEngine()).not.toThrow()
  })
})
