import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { FinancialState, MovementRule, ProjectionResult } from '../../../types'
import { comparisonPeriodFor, previousPeriodFor, samePeriodLastYearPeriod } from '../comparison'
import { buildAnswer } from '../engine'
import type { QueryPeriod, QuerySpec } from '../types'

const TODAY = '2026-12-04'
const DECEMBER = { startISO: '2026-12-01', endISO: TODAY, label: 'Diciembre' }

function emptyState(anchorDateISO = TODAY): FinancialState {
  const state = createEmptyFinancialState(anchorDateISO)
  state.initialized = true
  return state
}

function period(
  id: QueryPeriod['id'],
  startISO: string,
  endISO: string,
  label: string,
  direction: QueryPeriod['direction'] = 'current',
): QueryPeriod {
  return { id, startISO, endISO, label, direction }
}

function decemberPeriod(): QueryPeriod {
  return { id: 'this_month', ...DECEMBER, direction: 'current' }
}

function addExpense(
  state: FinancialState,
  amount: number,
  dateISO = '2026-12-02',
  category = 'Comida',
  title = 'Gasto',
): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount: -amount,
    pocketDeltas: { operating: -amount },
    title,
    category,
  })
}

function addIncome(
  state: FinancialState,
  amount: number,
  dateISO = '2026-12-01',
  category = 'Ingresos',
  title = 'Ingreso',
): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    pocketDeltas: { operating: amount },
    title,
    category,
  })
}

function projectionFor(
  state: FinancialState,
  startDateISO = TODAY,
  horizonDays = 60,
): ProjectionResult {
  return projectCashFlow(state, { startDateISO, horizonDays })
}

function rule(overrides: Partial<MovementRule> & Pick<MovementRule, 'id' | 'title'>): MovementRule {
  return {
    kind: 'expense',
    amount: 80_000,
    frequency: 'monthly',
    startDateISO: '2026-12-01',
    dayOfMonth: 2,
    pocketId: 'operating',
    category: 'Vivienda',
    active: true,
    ...overrides,
  }
}

function movementsSpec(overrides: Partial<QuerySpec> = {}): QuerySpec {
  return {
    kind: 'movements',
    movementKind: 'expense',
    period: decemberPeriod(),
    ...overrides,
  }
}

function eventsSpec(overrides: Partial<QuerySpec> = {}): QuerySpec {
  return {
    kind: 'events',
    movementKind: 'expense',
    period: decemberPeriod(),
    ...overrides,
  }
}

describe('previousPeriodFor', () => {
  test('shifts this month to the same day span in the previous month', () => {
    const current = period('this_month', '2026-12-01', TODAY, 'Diciembre')
    const previous = previousPeriodFor(current, TODAY)

    expect(previous).toMatchObject({
      startISO: '2026-11-01',
      endISO: '2026-11-04',
      direction: 'past',
    })
    expect(previous?.label).toBe('1–4 nov')
  })

  test('uses the full calendar month before a last_month period', () => {
    const lastMonth = period('last_month', '2026-11-01', '2026-11-30', 'Mes pasado', 'past')
    const previous = previousPeriodFor(lastMonth, TODAY)

    expect(previous).toMatchObject({ startISO: '2026-10-01', endISO: '2026-10-31' })
    expect(previous?.label).toBe('Octubre')
  })

  test('shifts week spans by seven days', () => {
    const thisWeek = period('this_week', '2026-11-30', TODAY, 'Esta semana')
    const lastWeek = period('last_week', '2026-11-23', '2026-11-29', 'Semana pasada', 'past')

    expect(previousPeriodFor(thisWeek, TODAY)).toMatchObject({
      startISO: '2026-11-23',
      endISO: '2026-11-27',
    })
    expect(previousPeriodFor(lastWeek, TODAY)).toMatchObject({
      startISO: '2026-11-16',
      endISO: '2026-11-22',
    })
  })

  test('moves single-day periods one day back', () => {
    expect(previousPeriodFor(period('today', TODAY, TODAY, 'Hoy'), TODAY)).toMatchObject({
      startISO: '2026-12-03',
      endISO: '2026-12-03',
    })
    expect(
      previousPeriodFor(period('yesterday', '2026-12-03', '2026-12-03', 'Ayer', 'past'), TODAY),
    ).toMatchObject({ startISO: '2026-12-02', endISO: '2026-12-02' })
  })

  test('mirrors a custom window immediately before its start', () => {
    const custom = period('custom', '2026-12-10', '2026-12-19', 'Rango', 'past')
    const previous = previousPeriodFor(custom, TODAY)

    expect(previous).toMatchObject({ startISO: '2026-11-30', endISO: '2026-12-09' })
    expect(previous?.label).toBe('30 nov – 9 dic')
  })

  test('mirrors future windows and shifts years one year back', () => {
    const future = period('next_7_days', TODAY, '2026-12-10', 'Próximos 7 días', 'future')
    expect(previousPeriodFor(future, TODAY)).toMatchObject({
      startISO: '2026-11-27',
      endISO: '2026-12-03',
    })

    const thisYear = period('this_year', '2026-01-01', TODAY, 'Este año')
    expect(previousPeriodFor(thisYear, TODAY)).toMatchObject({
      startISO: '2025-01-01',
      endISO: '2025-12-04',
    })
  })

  test('clamps month ends and leap days instead of inverting dates', () => {
    const march2026 = period('this_month', '2026-03-01', '2026-03-31', 'Marzo')
    expect(previousPeriodFor(march2026, TODAY)).toMatchObject({
      startISO: '2026-02-01',
      endISO: '2026-02-28',
    })

    const march2028 = period('this_month', '2028-03-01', '2028-03-31', 'Marzo')
    expect(previousPeriodFor(march2028, '2028-03-31')).toMatchObject({
      startISO: '2028-02-01',
      endISO: '2028-02-29',
    })
  })

  test('returns null for all_time and malformed input', () => {
    expect(
      previousPeriodFor(period('all_time', '0001-01-01', TODAY, 'Todo', 'past'), TODAY),
    ).toBeNull()
    expect(
      previousPeriodFor(period('custom', '2026-12-31', TODAY, 'Inválido', 'past'), TODAY),
    ).toBeNull()
    expect(
      previousPeriodFor(period('custom', '2026-13-01', TODAY, 'Inválido', 'past'), TODAY),
    ).toBeNull()
    expect(
      previousPeriodFor(period('this_month', '2026-12-01', TODAY, 'Diciembre'), '04/12/2026'),
    ).toBeNull()
  })
})

describe('samePeriodLastYearPeriod', () => {
  test('shifts both dates one year back and labels the earlier year', () => {
    const current = period('this_month', '2026-12-01', TODAY, 'Diciembre')
    const previous = samePeriodLastYearPeriod(current)

    expect(previous).toMatchObject({ startISO: '2025-12-01', endISO: '2025-12-04' })
    expect(previous?.label).toBe('1–4 dic 2025')
  })

  test('clamps February 29 to February 28', () => {
    const leapDay = period('today', '2028-02-29', '2028-02-29', 'Hoy')
    const previous = samePeriodLastYearPeriod(leapDay)

    expect(previous).toMatchObject({ startISO: '2027-02-28', endISO: '2027-02-28' })
    expect(previous?.label).toBe('28 feb 2027')
  })

  test('comparisonPeriodFor routes each mode', () => {
    const current = period('this_month', '2026-12-01', TODAY, 'Diciembre')
    expect(comparisonPeriodFor(current, TODAY, 'previous_period')).toMatchObject({
      startISO: '2026-11-01',
      endISO: '2026-11-04',
    })
    expect(comparisonPeriodFor(current, TODAY, 'same_period_last_year')).toMatchObject({
      startISO: '2025-12-01',
      endISO: '2025-12-04',
    })
  })
})

describe('buildAnswer · comparison', () => {
  test('compares this month against the equivalent previous period', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado diciembre')
    state = addExpense(state, 80_000, '2026-11-03', 'Comida', 'Mercado noviembre')

    const answer = buildAnswer(
      movementsSpec({ compare: 'previous_period' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.current.amount).toBe(100_000)
    expect(answer.previous.amount).toBe(80_000)
    expect(answer.delta).toBe(20_000)
    expect(answer.deltaPercent).toBe(25)
    expect(answer.direction).toBe('up')
    expect(answer.current.period).toEqual({ startISO: '2026-12-01', endISO: TODAY })
    expect(answer.previous.period).toEqual({ startISO: '2026-11-01', endISO: '2026-11-04' })
    expect(answer.current.label.length).toBeGreaterThan(0)
    expect(answer.previous.label.length).toBeGreaterThan(0)
    expect(answer.overline).toBe('1–4 dic vs 1–4 nov')
    expect(answer.caption).toBe('Comparado con 1–4 nov')
    expect(answer.scope).toBe('paid')
    expect(answer.filter).toMatchObject({
      kind: 'expense',
      scope: 'paid',
      source: 'ledger',
      period: { startISO: '2026-12-01', endISO: TODAY },
    })
  })

  test('returns a null percentage when the previous amount is zero', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')

    const answer = buildAnswer(
      movementsSpec({ compare: 'previous_period' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.previous.amount).toBe(0)
    expect(answer.delta).toBe(100_000)
    expect(answer.deltaPercent).toBeNull()
    expect(answer.direction).toBe('up')
  })

  test('compares income against income, not expenses', () => {
    let state = emptyState()
    state = addIncome(state, 500_000, '2026-12-01', 'Ingresos', 'Salario diciembre')
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado diciembre')
    state = addIncome(state, 400_000, '2026-11-03', 'Ingresos', 'Salario noviembre')
    state = addExpense(state, 300_000, '2026-11-03', 'Comida', 'Mercado noviembre')

    const answer = buildAnswer(
      movementsSpec({ movementKind: 'income', compare: 'previous_period' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.current.amount).toBe(500_000)
    expect(answer.previous.amount).toBe(400_000)
    expect(answer.delta).toBe(100_000)
    expect(answer.current.caption).toBe('1 movimiento pagado')
    expect(answer.previous.caption).toBe('1 movimiento pagado')
  })

  test('scope all compares paid only and says so', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addExpense(state, 80_000, '2026-11-03', 'Comida', 'Mercado')
    state.rules = [
      rule({ id: 'rent', title: 'Arriendo', amount: 70_000, dayOfMonth: 3, category: 'Vivienda' }),
    ]

    const answer = buildAnswer(
      movementsSpec({ scope: 'all', compare: 'previous_period' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.scope).toBe('paid')
    expect(answer.current.amount).toBe(100_000)
    expect(answer.previous.amount).toBe(80_000)
    expect(answer.footnote).toContain('Solo pagado')
  })

  test('ignores compare on kinds that are not comparable', () => {
    const state = emptyState()
    const answer = buildAnswer(
      { kind: 'balance', compare: 'previous_period' },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Saldo actual')
  })

  test('uses the same period one year earlier when asked', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addExpense(state, 60_000, '2025-12-02', 'Comida', 'Mercado 2025')

    const answer = buildAnswer(
      movementsSpec({ compare: 'same_period_last_year' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.current.amount).toBe(100_000)
    expect(answer.previous.amount).toBe(60_000)
    expect(answer.previous.period).toEqual({ startISO: '2025-12-01', endISO: '2025-12-04' })
    expect(answer.caption).toBe('Comparado con 1–4 dic 2025')
  })
})

describe('buildAnswer · movement events', () => {
  test('lists paid expenses sorted from newest to oldest with their total', () => {
    let state = emptyState()
    state = addExpense(state, 120_000, '2026-12-02', 'Comida', 'Almuerzo')
    state = addExpense(state, 80_000, '2026-12-03', 'Transporte', 'Bus')
    state = addExpense(state, 50_000, '2026-12-04', 'Ocio', 'Cine')

    const answer = buildAnswer(eventsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.title).toBe('Gastos')
    expect(answer.scope).toBe('paid')
    expect(answer.total).toBe(250_000)
    expect(answer.hasMore).toBe(false)
    expect(answer.events.map((event) => event.dateISO)).toEqual([
      '2026-12-04',
      '2026-12-03',
      '2026-12-02',
    ])
    expect(answer.events.every((event) => event.recordStatus === 'paid')).toBe(true)
    expect(answer.events.every((event) => event.source === 'ledger')).toBe(true)
    expect(answer.events.every((event) => event.kind === 'expense')).toBe(true)
    expect(answer.events.every((event) => event.unknownAmount === false)).toBe(true)
    expect(answer.filter).toMatchObject({
      kind: 'expense',
      scope: 'paid',
      source: 'ledger',
      period: { startISO: '2026-12-01', endISO: TODAY },
    })
  })

  test('lists registered events as pending', () => {
    const state = emptyState()
    state.rules = [
      rule({ id: 'rent', title: 'Arriendo', amount: 80_000, dayOfMonth: 3, category: 'Vivienda' }),
    ]

    const answer = buildAnswer(
      eventsSpec({ scope: 'registered' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.scope).toBe('registered')
    expect(answer.events).toHaveLength(1)
    expect(answer.events[0]).toMatchObject({
      title: 'Arriendo',
      recordStatus: 'pending',
      source: 'rule',
      amount: 80_000,
      kind: 'expense',
    })
    expect(answer.total).toBe(80_000)
  })

  test('clarifies an empty range with the movement suggestions', () => {
    const state = emptyState()
    const answer = buildAnswer(eventsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin movimientos')
    expect(answer.body).toBe('No hay gastos pagados en Diciembre.')
    expect(answer.suggestions[0]).toEqual({ label: 'Incluir pendientes', patch: { scope: 'all' } })
  })

  test('scope all with only registered plans does not claim both sources are empty', () => {
    const state = emptyState()
    state.rules = [
      rule({ id: 'rent', title: 'Arriendo', amount: 80_000, dayOfMonth: 3, category: 'Vivienda' }),
    ]

    const answer = buildAnswer(eventsSpec({ scope: 'all' }), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.body).toBe('No hay gastos pagados en Diciembre.')
  })

  test('scope all lists paid events only and explains what is left out', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state.rules = [
      rule({ id: 'rent', title: 'Arriendo', amount: 80_000, dayOfMonth: 3, category: 'Vivienda' }),
    ]

    const answer = buildAnswer(eventsSpec({ scope: 'all' }), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    // The visible series is paid, so the badge and the deep link say paid;
    // the footnote explains that registered plans were left out.
    expect(answer.scope).toBe('paid')
    expect(answer.events.every((event) => event.recordStatus === 'paid')).toBe(true)
    expect(answer.events.some((event) => event.title === 'Arriendo')).toBe(false)
    expect(answer.total).toBe(100_000)
    expect(answer.filter.scope).toBe('paid')
    expect(answer.footnote).toBe('Solo pagado; el registrado no está incluido.')
  })
})
