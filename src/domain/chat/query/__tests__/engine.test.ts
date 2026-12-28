import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { setOccurrencePaid } from '../../../occurrencePayment'
import { projectCashFlow } from '../../../projection'
import { recordCollectionSplit } from '../../../receivable'
import type { FinancialState, MovementRule, PocketId, ProjectionResult } from '../../../types'
import { buildAnswer, buildSpecComparison } from '../engine'
import type { QueryPeriod, QuerySpec } from '../types'

const TODAY = '2026-12-04'
const DECEMBER = { startISO: '2026-12-01', endISO: TODAY, label: 'Diciembre' }

function emptyState(anchorDateISO = TODAY): FinancialState {
  const state = createEmptyFinancialState(anchorDateISO)
  state.initialized = true
  return state
}

function setPocketBalance(state: FinancialState, pocketId: PocketId, balance: number): void {
  const pocket = state.pockets.find((item) => item.id === pocketId)
  if (!pocket) throw new Error(`Missing pocket ${pocketId}`)
  pocket.balance = balance
}

function decemberPeriod(): QueryPeriod {
  return { id: 'this_month', ...DECEMBER, direction: 'current' }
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

function addReversal(
  state: FinancialState,
  amount: number,
  dateISO = '2026-12-03',
  kind:
    | 'rule_payment_reversal'
    | 'debt_payment_reversal'
    | 'receivable_collection_reversal' = 'rule_payment_reversal',
): FinancialState {
  return appendLedgerEntry(state, {
    kind,
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    pocketDeltas: { operating: amount },
    cashAffected: true,
    title: 'Reverso',
    category: 'Comida',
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

describe('buildAnswer · movements', () => {
  test('sums paid expenses for the period', () => {
    let state = emptyState()
    state = addExpense(state, 120_000, '2026-12-02', 'Comida', 'Almuerzo')
    state = addExpense(state, 80_000, '2026-12-03', 'Transporte', 'Bus')
    state = addIncome(state, 500_000, '2026-12-01')
    const answer = buildAnswer(movementsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Gastos')
    expect(answer.overline).toBe('Diciembre · Pagado')
    expect(answer.amount).toBe(200_000)
    expect(answer.caption).toBe('2 movimientos pagados')
    expect(answer.detail).toMatchObject({
      kind: 'movements',
      periodLabel: 'Diciembre',
      rowsHeading: 'Por categoría',
      rowsShowShares: true,
      rows: [
        { label: 'Alimentación', amount: 120_000 },
        { label: 'Transporte', amount: 80_000 },
      ],
    })
    expect(answer.scope).toBe('paid')
    expect(answer.filter).toMatchObject({
      kind: 'expense',
      scope: 'paid',
      source: 'ledger',
      period: { startISO: '2026-12-01', endISO: TODAY },
    })
    expect(answer.secondary).toBeUndefined()
  })

  test('reports lunch and extra income separately from Danilo’s loan and repayment', () => {
    const state = appendLedgerEntry(
      addExpense(emptyState(), 18_000, TODAY, 'Alimentación', 'Almuerzo'),
      {
        kind: 'receivable_disbursement',
        effectiveDateISO: TODAY,
        recordedDateISO: TODAY,
        amount: -220_000,
        pocketDeltas: { operating: -220_000 },
        cashAffected: true,
        title: 'Viaje',
        category: 'Por cobrar',
        sourceId: 'viaje',
      },
    )
    const allocations = [
      { receivableId: 'cena', amount: 200_000 },
      { receivableId: 'viaje', amount: 220_000 },
    ]
    state.receivables = allocations.map(({ receivableId, amount }) => ({
      id: receivableId,
      title: receivableId,
      debtor: 'Danilo',
      amount,
      collected: false,
      includedInProjection: true,
      expectedDateISO: TODAY,
    }))
    const result = recordCollectionSplit(
      state,
      { allocations, amount: 450_000, extraIncome: 30_000, affectsCash: true, dateISO: TODAY },
      'split:danilo',
    )
    expect(result.ok).toBe(true)
    const projection = projectionFor(result.state)
    const answer = (spec: QuerySpec) => buildAnswer(spec, result.state, TODAY, projection)
    expect(answer(movementsSpec())).toMatchObject({ kind: 'metric', amount: 18_000 })
    expect(answer(movementsSpec({ movementKind: 'income' }))).toMatchObject({
      kind: 'metric',
      amount: 30_000,
    })
    expect(answer(movementsSpec({ kind: 'breakdown' }))).toMatchObject({
      kind: 'breakdown',
      total: 18_000,
    })
    const trend = answer({ kind: 'trend', movementKind: 'expense' })
    expect(trend.kind).toBe('trend')
    if (trend.kind === 'trend')
      expect(trend.months.at(-1)).toMatchObject({ income: 30_000, expense: 18_000 })
  })

  test('sums paid income without adding expenses', () => {
    let state = emptyState()
    state = addExpense(state, 120_000)
    state = addIncome(state, 500_000)
    const answer = buildAnswer(
      movementsSpec({ movementKind: 'income' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Ingresos')
    expect(answer.overline).toBe('Diciembre · Pagado')
    expect(answer.amount).toBe(500_000)
    expect(answer.caption).toBe('1 movimiento pagado')
  })

  test('reports a net total when movementKind is omitted', () => {
    let state = emptyState()
    state = addExpense(state, 120_000)
    state = addExpense(state, 80_000, '2026-12-03')
    state = addIncome(state, 500_000)
    const answer = buildAnswer(
      movementsSpec({ movementKind: undefined, explicitNet: true }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Movimientos')
    expect(answer.amount).toBe(300_000)
    expect(answer.caption).toBe('3 movimientos pagados')
  })

  test('filters movements by category', () => {
    let state = emptyState()
    state = addExpense(state, 120_000, '2026-12-02', 'Comida')
    state = addExpense(state, 80_000, '2026-12-03', 'Transporte')
    const answer = buildAnswer(
      movementsSpec({ category: 'comida' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(120_000)
    expect(answer.filter.category).toBe('Alimentación')
  })

  test('shows registered pending expenses as a separate secondary figure', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state.rules = [rule({ id: 'rent', title: 'Arriendo', amount: 80_000, category: 'Vivienda' })]
    const answer = buildAnswer(movementsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(100_000)
    expect(answer.secondary).toEqual({
      label: 'Registrado sin pagar',
      amount: 80_000,
      caption: '1 movimiento',
    })
    expect(answer.footnote).toBeUndefined()
  })

  test('never sums paid and registered in scope all', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state.rules = [rule({ id: 'rent', title: 'Arriendo', amount: 50_000, dayOfMonth: 3 })]
    const answer = buildAnswer(movementsSpec({ scope: 'all' }), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(100_000)
    expect(answer.secondary).toEqual({
      label: 'Registrado',
      amount: 50_000,
      caption: '1 movimiento',
    })
    expect(answer.overline).toBe('Diciembre · Pagado + registrado')
    expect(answer.filter.scope).toBe('all')
    expect(answer.amount + (answer.secondary?.amount ?? 0)).toBe(150_000)
  })

  test('a reversal reduces its bucket and never inflates the opposite one', () => {
    let state = emptyState()
    state = addIncome(state, 200_000, '2026-12-01')
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addReversal(state, 100_000, '2026-12-03')
    const expenses = buildAnswer(movementsSpec(), state, TODAY, projectionFor(state))
    const income = buildAnswer(
      movementsSpec({ movementKind: 'income' }),
      state,
      TODAY,
      projectionFor(state),
    )
    const net = buildAnswer(
      movementsSpec({ movementKind: undefined, explicitNet: true }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(expenses.kind).toBe('metric')
    expect(income.kind).toBe('metric')
    expect(net.kind).toBe('metric')
    if (expenses.kind !== 'metric' || income.kind !== 'metric' || net.kind !== 'metric') return
    expect(expenses.amount).toBe(0)
    expect(income.amount).toBe(200_000)
    expect(net.amount).toBe(200_000)
  })

  test('mentions transfers and yields left out of the ledger', () => {
    let state = emptyState()
    state = addExpense(state, 120_000, '2026-12-02')
    state = appendLedgerEntry(state, {
      kind: 'pocket_transfer',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: 500_000,
      pocketDeltas: { operating: -500_000, remunerated: 500_000 },
      title: 'Ahorro',
      category: 'Transferencias',
    })
    state = appendLedgerEntry(state, {
      kind: 'yield_accrual',
      effectiveDateISO: '2026-12-04',
      recordedDateISO: '2026-12-04',
      amount: 5_000,
      pocketDeltas: { remunerated: 5_000 },
      title: 'Rendimiento',
      category: 'Rendimientos',
    })
    const answer = buildAnswer(movementsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(120_000)
    expect(answer.footnote).toBe('No incluye transferencias ni rendimientos')
  })

  test('clamps all_time to the state anchor date', () => {
    let state = emptyState('2026-12-01')
    state = addExpense(state, 500_000, '2026-11-15', 'Comida', 'Viejo')
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Reciente')
    const answer = buildAnswer(
      movementsSpec({ period: period('all_time', '2026-01-01', TODAY, 'Todo', 'past') }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(100_000)
    expect(answer.filter.period).toEqual({ startISO: '2026-12-01', endISO: TODAY })
  })

  test('clarifies an empty paid period with useful suggestions', () => {
    const state = emptyState()
    const answer = buildAnswer(movementsSpec(), state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin movimientos')
    expect(answer.body).toBe('No hay gastos pagados en Diciembre.')
    expect(answer.suggestions[0]).toEqual({ label: 'Incluir pendientes', patch: { scope: 'all' } })
    const lastMonth = answer.suggestions[1]?.patch.period
    expect(lastMonth).toMatchObject({
      id: 'last_month',
      startISO: '2026-11-01',
      endISO: '2026-11-30',
      direction: 'past',
    })
  })

  for (const kind of ['movements', 'breakdown', 'events'] as const) {
    test(`empty ${kind} keeps scope and period filters available`, () => {
      const state = addExpense(emptyState(), 100_000)
      const projection = projectionFor(state)
      const spec = movementsSpec({
        kind,
        scope: 'all',
        period: period('last_week', '2026-11-23', '2026-11-29', 'Semana pasada', 'past'),
      })
      const empty = buildAnswer(spec, state, TODAY, projection)
      expect(empty.kind).toBe('clarify')
      if (empty.kind !== 'clarify') return
      expect(empty.suggestions[0]).toEqual({ label: 'Ver solo pagados', patch: { scope: 'paid' } })
      const current = empty.suggestions.find((item) => item.label === 'Este mes')
      expect(current?.patch.period).toMatchObject({ id: 'this_month', endISO: TODAY })
      const restored = buildAnswer({ ...spec, ...current?.patch }, state, TODAY, projection)
      expect(restored.kind).toBe(kind === 'movements' ? 'metric' : kind)
    })
  }

  test('distinguishes an empty registered period', () => {
    const state = emptyState()
    const answer = buildAnswer(
      movementsSpec({ scope: 'registered' }),
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.body).toBe('No hay movimientos registrados en Diciembre.')
  })
})

describe('buildAnswer · breakdown', () => {
  test('legacy food and unnamed categories use the same labels in breakdowns and their detail', () => {
    let state = emptyState()
    for (const [category, value] of [
      ['Comida', 18000],
      ['Alimentación', 2000],
      ['', 10000],
      ['Otros', 5000],
    ] as const) {
      state = addExpense(state, value, '2026-12-02', category, 'Compra')
    }
    const projection = projectionFor(state)
    const answer = buildAnswer(movementsSpec({ kind: 'breakdown' }), state, TODAY, projection)
    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.rows.map((row) => [row.label, row.amount])).toEqual([
      ['Alimentación', 20000],
      ['Sin categoría', 10000],
      ['Otros', 5000],
    ])
    for (const row of answer.rows) {
      expect(row.filter.category).toBe(row.label)
      expect(
        buildAnswer(movementsSpec({ category: row.filter.category }), state, TODAY, projection),
      ).toMatchObject({ kind: 'metric', amount: row.amount })
    }
  })
  test('groups categories, keeps the top five and folds the rest into Otros', () => {
    let state = emptyState()
    const groups = [
      ['Comida', 100_000],
      ['Transporte', 90_000],
      ['Vivienda', 80_000],
      ['Servicios', 70_000],
      ['Salud', 60_000],
      ['Ocio', 50_000],
    ] as const
    for (const [category, amount] of groups) {
      state = addExpense(state, amount, '2026-12-02', category, category)
    }
    const answer = buildAnswer(
      { kind: 'breakdown', movementKind: 'expense', period: decemberPeriod() },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.title).toBe('En qué gasté')
    expect(answer.scope).toBe('paid')
    expect(answer.total).toBe(450_000)
    expect(answer.rows).toHaveLength(6)
    expect(answer.rows.slice(0, 5).map((row) => row.label)).toEqual([
      'Alimentación',
      'Transporte',
      'Vivienda',
      'Servicios',
      'Salud',
    ])
    expect(answer.rows[5]).toMatchObject({ label: 'Otros', amount: 50_000 })
    const shareSum = answer.rows.reduce((sum, row) => sum + row.share, 0)
    expect(shareSum).toBeCloseTo(1, 10)
    expect(answer.rows[0]?.filter.category).toBe('Alimentación')
    expect(answer.rows[5]?.filter.category).toBeUndefined()
  })

  test('breaks down registered income from the projection', () => {
    const state = emptyState()
    state.rules = [
      rule({
        id: 'salary',
        title: 'Salario',
        kind: 'income',
        amount: 200_000,
        category: 'Ingresos',
        dayOfMonth: 2,
      }),
    ]
    const answer = buildAnswer(
      {
        kind: 'breakdown',
        movementKind: 'income',
        scope: 'registered',
        period: decemberPeriod(),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.title).toBe('En qué ingresé')
    expect(answer.scope).toBe('registered')
    expect(answer.total).toBe(200_000)
    expect(answer.rows).toHaveLength(1)
    expect(answer.rows[0]).toMatchObject({ label: 'Ingresos', amount: 200_000, share: 1 })
  })

  test('clarifies when there is nothing to group', () => {
    const state = emptyState()
    const answer = buildAnswer(
      { kind: 'breakdown', movementKind: 'expense', period: decemberPeriod() },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin desglose')
    expect(answer.body).toBe('No hay gastos pagados en Diciembre.')
  })
})

describe('buildAnswer · balance, debts and receivables', () => {
  test('briefing and available money agree across an overdrawn goal payment', () => {
    const state = emptyState()
    state.liquidityFloor = 0
    setPocketBalance(state, 'operating', 350_000)
    state.pockets.push({
      id: 'reserve',
      name: 'Reserva',
      balance: 100_000,
      rateEA: 0,
      createdAtISO: TODAY,
    })
    state.goals = [
      {
        id: 'trip',
        title: 'Viaje',
        targetAmount: 500_000,
        pocketId: 'reserve',
        createdAtISO: TODAY,
        status: 'active',
      },
    ]
    state.rules.push(
      rule({ id: 'rent', title: 'Arriendo', amount: 900_000, pocketId: 'reserve', dayOfMonth: 4 }),
    )
    const projection = projectionFor(state)
    const scheduled = projection.timelineEvents.find((event) => event.key === `rent:${TODAY}`)!
    const paid = setOccurrencePaid(state, scheduled.key, true, scheduled, true, TODAY)
    for (const current of [state, paid]) {
      const forecast = projectionFor(current)
      expect(buildAnswer({ kind: 'briefing' }, current, TODAY, forecast)).toMatchObject({
        amount: -450_000,
        detail: {
          pendingTotal: current === paid ? 0 : 900_000,
          pendingCount: current === paid ? 0 : 1,
        },
      })
      expect(buildAnswer({ kind: 'safe_to_spend' }, current, TODAY, forecast)).toMatchObject({
        title: 'Faltante',
        amount: -450_000,
        secondary: undefined,
      })
      expect(
        buildAnswer(
          { kind: 'what_if', whatIfMode: 'income', whatIfAmount: 100_000 },
          current,
          TODAY,
          forecast,
        ),
      ).toMatchObject({
        amount: -350_000,
        caption: 'Si recibes $100.000, te faltarían $350.000.',
      })
    }
  })

  test('the available waterfall reconciles even when the floor is above the balance', () => {
    const state = emptyState()
    state.liquidityFloor = 250_000
    setPocketBalance(state, 'operating', 100_000)
    const answer = buildAnswer({ kind: 'safe_to_spend' }, state, TODAY, projectionFor(state))
    if (answer.kind !== 'metric' || answer.detail?.kind !== 'available')
      throw new Error('Missing waterfall')
    expect(answer.amount).toBe(-150_000)
    expect(answer.detail.rows.reduce((sum, row) => sum + row.amount, 0)).toBe(answer.amount)
  })

  test('briefing pace uses paid expenses net of reversals while preserving available money', () => {
    let state = emptyState('2026-11-01')
    setPocketBalance(state, 'operating', 600_000)
    state = addExpense(state, 50_000, TODAY)
    state = addReversal(state, 10_000, TODAY)
    state = addIncome(state, 100_000, TODAY)
    const projection = projectionFor(state)
    const answer = buildAnswer({ kind: 'briefing' }, state, TODAY, projection)
    const safe = buildAnswer({ kind: 'safe_to_spend' }, state, TODAY, projection)
    if (answer.kind !== 'metric' || answer.detail?.kind !== 'briefing' || safe.kind !== 'metric')
      throw new Error('Missing pace')
    expect(answer.detail.spent).toBe(40_000)
    expect(answer.detail.expected).toBeGreaterThan(0)
    expect(answer.amount).toBe(safe.amount)
    expect(answer.detail.pendingCount).toBe(0)
  })

  test('what-if cards describe the hypothetical change without mutating balances', () => {
    const state = emptyState()
    setPocketBalance(state, 'operating', 100_000)
    const answer = buildAnswer(
      { kind: 'what_if', whatIfAmount: 150_000 },
      state,
      TODAY,
      projectionFor(state),
    )
    if (answer.kind !== 'metric' || answer.detail?.kind !== 'simulation')
      throw new Error('Missing scenario')
    expect(answer.detail.scenario).toBe('Si gastas $150.000')
    expect(answer.caption).toBe('Si gastas $150.000, te faltarían $50.000.')
    expect(answer.detail.explanation).toContain('$50.000')
    expect(answer.detail.params).toMatchObject({
      mode: 'expense',
      initialAmount: 150_000,
      availableBefore: 100_000,
    })
    expect(state.pockets.find((pocket) => pocket.id === 'operating')?.balance).toBe(100_000)
  })

  test('returns the real balance split by pocket', () => {
    const state = createSampleFinancialState(TODAY)
    const answer = buildAnswer({ kind: 'balance' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Saldo actual')
    expect(answer.overline).toBe('Hoy')
    expect(answer.amount).toBe(6_050_000)
    expect(answer.detail).toMatchObject({
      kind: 'balance',
      rows: [
        { label: 'Cuenta operativa', amount: 1_850_000 },
        { label: 'Bolsillo remunerado', amount: 4_200_000 },
      ],
    })
    expect(answer.caption).toBe('Cuenta operativa $1.850.000 · Bolsillo remunerado $4.200.000')
    expect(answer.filter).toEqual({})
  })

  test('guards a non-finite balance instead of leaking NaN', () => {
    const state = emptyState()
    setPocketBalance(state, 'operating', Number.NaN)
    setPocketBalance(state, 'remunerated', Number.POSITIVE_INFINITY)
    const answer = buildAnswer({ kind: 'balance' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(0)
    expect(answer.caption).toBe('Cuenta operativa $0 · Bolsillo remunerado $0')
  })

  test('shows every active pocket and skips archived ones', () => {
    const state = createSampleFinancialState(TODAY)
    state.pockets.push({
      id: 'pk-1',
      name: 'Ahorro viaje',
      balance: 300_000,
      rateEA: 0.12,
      createdAtISO: TODAY,
    })
    state.pockets.push({
      id: 'pk-2',
      name: 'Bolsillo viejo',
      balance: 900_000,
      rateEA: 0,
      archived: true,
      createdAtISO: TODAY,
    })
    const answer = buildAnswer({ kind: 'balance' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(6_350_000)
    expect(answer.caption).toBe(
      'Cuenta operativa $1.850.000 · Bolsillo remunerado $4.200.000 · Ahorro viaje $300.000',
    )
  })

  test('lists active debts with the next projected payment', () => {
    const state = createSampleFinancialState(TODAY)
    const answer = buildAnswer({ kind: 'debts' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('debts')
    if (answer.kind !== 'debts') return
    expect(answer.title).toBe('Deudas')
    expect(answer.total).toBe(2_400_000)
    expect(answer.rows).toHaveLength(1)
    expect(answer.rows[0]).toMatchObject({
      debtId: 'sample-debt-1',
      name: 'Tarjeta de crédito',
      balance: 2_400_000,
      monthlyPayment: 450_000,
    })
    expect(answer.nextPayment).toEqual({
      debtId: 'sample-debt-1',
      dateISO: '2026-12-05',
      amount: 450_000,
      debtName: 'Tarjeta de crédito',
    })
    expect(answer.caption).toBe('1 deuda activa')
  })

  test('clarifies when there are no active debts', () => {
    const state = emptyState()
    const answer = buildAnswer({ kind: 'debts' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin deudas')
  })

  test('lists pending receivables', () => {
    const state = createSampleFinancialState(TODAY)
    const answer = buildAnswer({ kind: 'receivables' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('receivables')
    if (answer.kind !== 'receivables') return
    expect(answer.title).toBe('Por cobrar')
    expect(answer.total).toBe(350_000)
    expect(answer.rows[0]).toMatchObject({
      receivableId: 'sample-rec-1',
      debtor: 'Contacto de ejemplo',
      title: 'Reembolso compartido',
      amount: 350_000,
      expectedDateISO: '2026-12-19',
    })
    expect(answer.caption).toBe('1 cobro pendiente')
  })

  test('clarifies when there are no pending receivables', () => {
    const state = emptyState()
    const answer = buildAnswer({ kind: 'receivables' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin cobros pendientes')
  })
})

describe('buildAnswer · upcoming', () => {
  test('lists the next 30 days of expenses sorted by date', () => {
    const state = createSampleFinancialState(TODAY)
    const answer = buildAnswer({ kind: 'upcoming' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.title).toBe('Próximos pagos')
    expect(answer.scope).toBe('registered')
    expect(answer.events.length).toBeGreaterThan(0)
    expect(answer.events.every((event) => event.recordStatus === 'pending')).toBe(true)
    expect(answer.events.every((event) => event.source === 'rule' || event.source === 'debt')).toBe(
      true,
    )
    expect(answer.events.map((event) => event.dateISO)).toEqual(
      [...answer.events.map((event) => event.dateISO)].sort(),
    )
    expect(answer.total).toBe(3_850_000)
    expect(answer.hasMore).toBe(false)
    expect(answer.filter).toMatchObject({
      scope: 'registered',
      kind: 'expense',
      period: { startISO: TODAY, endISO: '2027-01-02' },
    })
  })

  test('lists upcoming income without receivables or yields', () => {
    const state = createSampleFinancialState(TODAY)
    const answer = buildAnswer(
      { kind: 'upcoming', movementKind: 'income' },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.title).toBe('Próximos ingresos')
    expect(answer.events.every((event) => event.kind === 'income')).toBe(true)
    expect(answer.events.every((event) => event.source === 'rule')).toBe(true)
    expect(answer.total).toBe(6_900_000)
  })

  test('caps the visible events and flags hasMore', () => {
    const state = emptyState()
    setPocketBalance(state, 'operating', 5_000_000)
    for (let day = 5; day <= 16; day += 1) {
      state.rules.push(
        rule({
          id: `once-${day}`,
          title: `Gasto ${day}`,
          amount: 10_000,
          frequency: 'once',
          startDateISO: `2026-12-${String(day).padStart(2, '0')}`,
          dayOfMonth: undefined,
        }),
      )
    }
    const answer = buildAnswer({ kind: 'upcoming' }, state, TODAY, projectionFor(state, TODAY, 40))

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.events).toHaveLength(10)
    expect(answer.hasMore).toBe(true)
    expect(answer.total).toBe(120_000)
  })

  test('clarifies when no scheduled events fall in the horizon', () => {
    const state = emptyState()
    const answer = buildAnswer(
      { kind: 'upcoming', horizonDays: 3 },
      state,
      TODAY,
      projectionFor(state, TODAY, 10),
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin pagos próximos')
    expect(answer.body).toBe('No hay pagos programados en los próximos 3 días.')
  })
})

describe('buildAnswer · projection', () => {
  test('uses the current month end and reports the lowest projected point', () => {
    const state = createSampleFinancialState(TODAY)
    const projection = projectionFor(state)
    const expectedPoints = projection.points.filter(
      (point) => point.dateISO >= TODAY && point.dateISO <= '2026-12-31',
    )
    const expectedLast = expectedPoints[expectedPoints.length - 1]!
    const expectedLowest = expectedPoints.reduce((best, point) =>
      point.total < best.total ? point : best,
    )

    const answer = buildAnswer({ kind: 'projection' }, state, TODAY, projection)

    expect(answer.kind).toBe('projection')
    if (answer.kind !== 'projection') return
    expect(answer.title).toBe('Cómo voy')
    expect(answer.endDateISO).toBe('2026-12-31')
    expect(answer.endBalance).toBe(expectedLast.total)
    expect(answer.lowest).toEqual({ dateISO: expectedLowest.dateISO, total: expectedLowest.total })
    expect(answer.points.length).toBeLessThanOrEqual(30)
    expect(answer.points[0]?.dateISO).toBe(TODAY)
    expect(answer.points[answer.points.length - 1]?.dateISO).toBe('2026-12-31')
    expect(answer.breaches).toBe(0)
    expect(answer.floor).toBe(state.liquidityFloor)
    expect(answer.caption).toBe('Proyección hasta el 31 Dic')
  })

  test('samples long horizons and counts floor breaches in range', () => {
    const state = emptyState()
    setPocketBalance(state, 'operating', 10_000_000)
    state.liquidityFloor = 20_000_000
    const projection = projectionFor(state, TODAY, 90)
    const answer = buildAnswer({ kind: 'projection', horizonDays: 90 }, state, TODAY, projection)

    expect(answer.kind).toBe('projection')
    if (answer.kind !== 'projection') return
    expect(answer.endDateISO).toBe('2027-03-03')
    expect(answer.endBalance).toBe(10_000_000)
    expect(answer.lowest.total).toBe(10_000_000)
    expect(answer.breaches).toBe(90)
    expect(answer.points).toHaveLength(30)
    expect(answer.points[0]?.dateISO).toBe(TODAY)
    expect(answer.points[answer.points.length - 1]?.dateISO).toBe('2027-03-03')
  })

  test('paid breakdown exposes registered rows as a secondary tab', () => {
    const state = addExpense(emptyState(), 10_000, '2026-12-02', 'Comida', 'Almuerzo')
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
    const answer = buildAnswer(
      { kind: 'breakdown', period: decemberPeriod(), movementKind: 'expense' },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('breakdown')
    if (answer.kind === 'breakdown') {
      expect(answer.total).toBe(10_000)
      expect(answer.rows[0]?.label).toBe('Alimentación')
      expect(answer.secondary?.scope).toBe('registered')
      expect(answer.secondary?.total).toBe(380_000)
      expect(answer.secondary?.rows[0]?.label).toBe('Servicios')
    }
  })

  test('uses natural Spanish in empty past-period bodies', () => {
    const state = emptyState()
    const answer = buildAnswer(
      {
        kind: 'movements',
        period: period('last_month', '2026-11-01', '2026-11-30', 'Mes pasado', 'past'),
        movementKind: 'expense',
      },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('clarify')
    if (answer.kind === 'clarify') {
      expect(answer.body).toBe('No hay gastos pagados el mes pasado.')
    }
  })

  test('does not count a payment reversed in the same range', () => {
    let state = addExpense(emptyState(), 10_000)
    const paymentId = state.ledger?.at(-1)?.id
    state = appendLedgerEntry(state, {
      kind: 'rule_payment_reversal',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: 10_000,
      pocketDeltas: { operating: 10_000 },
      title: 'Gasto',
      category: 'Comida',
      ...(paymentId ? { reversesId: paymentId } : {}),
    })
    const answer = buildAnswer(
      { kind: 'movements', period: decemberPeriod(), movementKind: 'expense' },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(answer.kind).toBe('clarify')
  })

  test('filters movements and breakdown by pocket', () => {
    let state = addExpense(emptyState(), 10_000, '2026-12-02', 'Comida', 'Almuerzo')
    state = appendLedgerEntry(state, {
      kind: 'rule_payment',
      effectiveDateISO: '2026-12-03',
      recordedDateISO: '2026-12-03',
      amount: -20_000,
      pocketDeltas: { remunerated: -20_000 },
      title: 'Café',
      category: 'Comida',
    })
    const projection = projectionFor(state)

    const operating = buildAnswer(
      {
        kind: 'movements',
        period: decemberPeriod(),
        movementKind: 'expense',
        pocketId: 'operating',
      },
      state,
      TODAY,
      projection,
    )
    expect(operating.kind).toBe('metric')
    if (operating.kind === 'metric') expect(operating.amount).toBe(10_000)

    const remunerated = buildAnswer(
      {
        kind: 'movements',
        period: decemberPeriod(),
        movementKind: 'expense',
        pocketId: 'remunerated',
      },
      state,
      TODAY,
      projection,
    )
    expect(remunerated.kind).toBe('metric')
    if (remunerated.kind === 'metric') expect(remunerated.amount).toBe(20_000)

    const breakdown = buildAnswer(
      {
        kind: 'breakdown',
        period: decemberPeriod(),
        movementKind: 'expense',
        pocketId: 'remunerated',
      },
      state,
      TODAY,
      projection,
    )
    expect(breakdown.kind).toBe('breakdown')
    if (breakdown.kind === 'breakdown') {
      expect(breakdown.total).toBe(20_000)
      expect(breakdown.rows[0]?.amount).toBe(20_000)
    }
  })

  test('clarifies when the period has no projected points', () => {
    const state = emptyState()
    const projection = projectionFor(state)
    const answer = buildAnswer(
      {
        kind: 'projection',
        period: period('last_month', '2026-11-01', '2026-11-30', 'Noviembre', 'past'),
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin proyección')
    expect(answer.body).toBe('No hay puntos de proyección hasta el 30 Nov.')
  })
})

describe('buildAnswer · trend', () => {
  test('defaults to six months with short labels and zero months', () => {
    let state = emptyState()
    state = addExpense(state, 120_000, '2026-12-02', 'Comida', 'Mercado')
    state = addIncome(state, 500_000, '2026-11-10', 'Ingresos', 'Salario')
    const answer = buildAnswer(
      { kind: 'trend', movementKind: 'expense' },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.title).toBe('Tendencia')
    expect(answer.filter.kind).toBe('expense')
    expect(answer.scope).toBe('paid')
    expect(answer.caption).toBe('Últimos 6 meses · Pagado')
    expect(answer.months.map((month) => month.monthISO)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ])
    expect(answer.months.map((month) => month.label)).toEqual([
      'Jul',
      'Ago',
      'Sep',
      'Oct',
      'Nov',
      'Dic',
    ])
    expect(answer.months[0]).toMatchObject({ income: 0, expense: 0 })
    expect(answer.months[4]).toMatchObject({ income: 500_000, expense: 0 })
    expect(answer.months[5]).toMatchObject({ income: 0, expense: 120_000 })
    expect(answer.filter).toMatchObject({
      kind: 'expense',
      scope: 'paid',
      source: 'ledger',
      period: { startISO: '2026-07-01', endISO: TODAY },
    })
  })

  test('returns zero months instead of clarifying for an empty ledger', () => {
    const state = emptyState()
    const answer = buildAnswer({ kind: 'trend' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.months).toHaveLength(6)
    expect(answer.months.every((month) => month.income === 0 && month.expense === 0)).toBe(true)
  })

  test('uses an explicit period and includes every month in it', () => {
    let state = emptyState()
    state = addExpense(state, 90_000, '2026-03-15', 'Comida', 'Mercado')
    const answer = buildAnswer(
      {
        kind: 'trend',
        period: period('this_year', '2026-01-01', TODAY, 'Este año', 'current'),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.caption).toBe('Este año · Pagado')
    expect(answer.months).toHaveLength(12)
    expect(answer.months[0]).toMatchObject({ monthISO: '2026-01', label: 'Ene' })
    expect(answer.months[11]).toMatchObject({ monthISO: '2026-12', label: 'Dic' })
    expect(answer.months[2]).toMatchObject({ income: 0, expense: 90_000 })
  })

  test('keeps income and expense as positive magnitudes', () => {
    let state = emptyState()
    state = addIncome(state, 700_000, '2026-12-01', 'Ingresos', 'Salario')
    state = addExpense(state, 250_000, '2026-12-02', 'Comida', 'Mercado')
    const answer = buildAnswer({ kind: 'trend' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.months[5]).toMatchObject({ income: 700_000, expense: 250_000 })
  })

  test('applies reversals to the bucket they undo', () => {
    let state = emptyState()
    state = addIncome(state, 200_000, '2026-12-01', 'Ingresos', 'Salario')
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addReversal(state, 100_000, '2026-12-03')
    const answer = buildAnswer({ kind: 'trend' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.months[5]).toMatchObject({ income: 200_000, expense: 0 })
  })

  test('uses the registered projection when scope is registered', () => {
    const state = emptyState()
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 80_000,
        dayOfMonth: 2,
        startDateISO: '2026-12-01',
      }),
    ]
    const answer = buildAnswer(
      { kind: 'trend', scope: 'registered' },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.scope).toBe('registered')
    expect(answer.caption).toBe('Últimos 6 meses · Registrado')
    expect(answer.months[5]).toMatchObject({ income: 0, expense: 80_000 })
    expect(answer.months[4]).toMatchObject({ income: 0, expense: 0 })
  })

  test('scope all keeps the paid series and notes registered is excluded', () => {
    let state = emptyState()
    state = addExpense(state, 50_000, '2026-12-02', 'Comida', 'Mercado')
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 80_000,
        dayOfMonth: 3,
        startDateISO: '2026-12-01',
      }),
    ]
    const answer = buildAnswer({ kind: 'trend', scope: 'all' }, state, TODAY, projectionFor(state))

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.scope).toBe('paid')
    expect(answer.months[5]).toMatchObject({ income: 0, expense: 50_000 })
    expect(answer.footnote).toBe('Solo pagado; el registrado no está incluido.')
    expect(answer.filter.scope).toBe('paid')
  })

  test('guards an empty range and non-finite amounts', () => {
    const invalid = buildAnswer(
      {
        kind: 'trend',
        period: period('custom', '2026-12-31', '2026-12-01', 'Rango inválido', 'past'),
      },
      emptyState(),
      TODAY,
      projectionFor(emptyState()),
    )
    expect(invalid.kind).toBe('clarify')

    const state = addExpense(emptyState(), 100_000, '2026-12-02', 'Comida', 'Mercado')
    const entry = state.ledger?.[0]
    if (entry) entry.amount = Number.NaN
    const answer = buildAnswer({ kind: 'trend' }, state, TODAY, projectionFor(state))
    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(Number.isFinite(answer.months[5]?.expense)).toBe(true)
    expect(answer.months[5]?.expense).toBe(0)
  })
})

describe('buildAnswer · breakdown all', () => {
  test('returns paid rows and registered rows separately without summing them', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 50_000,
        dayOfMonth: 3,
        startDateISO: '2026-12-01',
        category: 'Vivienda',
      }),
    ]
    const answer = buildAnswer(
      {
        kind: 'breakdown',
        movementKind: 'expense',
        scope: 'all',
        period: decemberPeriod(),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.scope).toBe('all')
    expect(answer.total).toBe(100_000)
    expect(answer.rows).toHaveLength(1)
    expect(answer.rows[0]).toMatchObject({ label: 'Alimentación', amount: 100_000, share: 1 })
    expect(answer.caption).toBe('1 categoría · Diciembre')
    expect(answer.secondary).toBeDefined()
    expect(answer.secondary?.scope).toBe('registered')
    expect(answer.secondary?.total).toBe(50_000)
    expect(answer.secondary?.rows).toHaveLength(1)
    expect(answer.secondary?.rows[0]).toMatchObject({
      label: 'Vivienda',
      amount: 50_000,
      share: 1,
    })
    expect(answer.secondary?.caption).toBe('1 categoría · Diciembre')
    expect(answer.footnote).toBe('Pagado y registrado se muestran por separado.')
    expect(answer.total).not.toBe(150_000)
  })

  test('clarifies only when both sources are empty', () => {
    const empty = buildAnswer(
      {
        kind: 'breakdown',
        movementKind: 'expense',
        scope: 'all',
        period: decemberPeriod(),
      },
      emptyState(),
      TODAY,
      projectionFor(emptyState()),
    )
    expect(empty.kind).toBe('clarify')

    const state = emptyState()
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 50_000,
        dayOfMonth: 3,
        startDateISO: '2026-12-01',
        category: 'Vivienda',
      }),
    ]
    const onlyRegistered = buildAnswer(
      {
        kind: 'breakdown',
        movementKind: 'expense',
        scope: 'all',
        period: decemberPeriod(),
      },
      state,
      TODAY,
      projectionFor(state),
    )
    expect(onlyRegistered.kind).toBe('breakdown')
    if (onlyRegistered.kind !== 'breakdown') return
    expect(onlyRegistered.total).toBe(0)
    expect(onlyRegistered.rows).toHaveLength(0)
    expect(onlyRegistered.secondary?.total).toBe(50_000)
  })
})

function addYield(state: FinancialState, amount: number, dateISO = '2026-12-02'): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'yield_accrual',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount,
    pocketDeltas: { remunerated: amount },
    title: 'Rendimiento',
    category: 'Rendimientos',
  })
}

describe('buildAnswer · yields', () => {
  test('sums only yield accruals inside the period', () => {
    let state = emptyState()
    state = addYield(state, 5_000, '2026-12-02')
    state = addYield(state, 2_500, '2026-12-04')
    state = addYield(state, 7_000, '2026-11-15')
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addIncome(state, 500_000, '2026-12-01', 'Ingresos', 'Salario')
    const answer = buildAnswer(
      { kind: 'yields', period: decemberPeriod() },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Rendimientos')
    expect(answer.overline).toBe('Diciembre · Remunerada')
    expect(answer.amount).toBe(7_500)
    expect(answer.caption).toBe('2 rendimientos')
    expect(answer.scope).toBeUndefined()
    expect(answer.filter).toEqual({
      period: { startISO: '2026-12-01', endISO: TODAY },
      source: 'yield',
    })
    expect(answer.footnote).toBe('No es ingreso ordinario; se abona a la remunerada.')
  })

  test('clarifies when the period has no yields', () => {
    const state = emptyState()
    const answer = buildAnswer(
      { kind: 'yields', period: decemberPeriod() },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind !== 'clarify') return
    expect(answer.title).toBe('Sin rendimientos')
    expect(answer.body).toBe('No hay rendimientos abonados en Diciembre.')
    expect(answer.suggestions).toEqual([])
  })

  test('does not compare yields', () => {
    let state = emptyState()
    state = addYield(state, 3_000, '2026-12-02')
    const answer = buildAnswer(
      { kind: 'yields', period: decemberPeriod(), compare: 'previous_period' },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.amount).toBe(3_000)
  })
})

describe('buildAnswer · scheduled dates', () => {
  test('forwards the scheduled date of a late paid rule occurrence', () => {
    const base = emptyState('2026-01-01')
    base.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const scheduled = projectCashFlow(base, {
      startDateISO: '2026-01-01',
      horizonDays: 31,
    }).timelineEvents.find((event) => event.key === 'rent:2026-01-15')!
    const state = setOccurrencePaid(base, 'rent:2026-01-15', true, scheduled, true, '2026-01-17')
    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        period: period('this_month', '2026-01-01', '2026-01-31', 'Enero'),
      },
      state,
      '2026-01-17',
      projectionFor(state, '2026-01-17'),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.periodLabel).toBe('Enero')
    expect(answer.events).toHaveLength(1)
    expect(answer.events[0]).toMatchObject({
      dateISO: '2026-01-17',
      scheduledDateISO: '2026-01-15',
    })
  })
})

describe('buildAnswer · overdue', () => {
  test('marks a pending occurrence before today and sorts it first', () => {
    const state = emptyState()
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 80_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 3,
        category: 'Vivienda',
      }),
      rule({
        id: 'internet',
        title: 'Internet',
        amount: 50_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 20,
        category: 'Servicios',
      }),
    ]
    const answer = buildAnswer(
      {
        kind: 'upcoming',
        period: period('this_month', '2026-12-01', '2026-12-31', 'Diciembre'),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.events.map((event) => event.dateISO)).toEqual(['2026-12-03', '2026-12-20'])
    expect(answer.events.map((event) => event.title)).toEqual(['Arriendo', 'Internet'])
    expect(answer.events[0]).toMatchObject({
      dateISO: '2026-12-03',
      overdue: true,
    })
    expect(answer.events[1]?.overdue).toBeUndefined()
  })

  test('a future occurrence is never overdue', () => {
    const state = emptyState()
    state.rules = [
      rule({
        id: 'internet',
        title: 'Internet',
        amount: 50_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 20,
      }),
    ]
    const answer = buildAnswer(
      {
        kind: 'upcoming',
        period: period('this_month', '2026-12-01', '2026-12-31', 'Diciembre'),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.events).toHaveLength(1)
    expect(answer.events[0]?.overdue).toBeUndefined()
  })

  test('forwards overdue from registered movement events', () => {
    const state = emptyState()
    state.rules = [
      rule({
        id: 'rent',
        title: 'Arriendo',
        amount: 80_000,
        frequency: 'monthly',
        startDateISO: '2026-12-01',
        dayOfMonth: 3,
        category: 'Vivienda',
      }),
    ]
    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        scope: 'registered',
        period: period('this_month', '2026-12-01', '2026-12-04', 'Diciembre'),
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.events).toHaveLength(1)
    expect(answer.events[0]).toMatchObject({
      dateISO: '2026-12-03',
      recordStatus: 'pending',
      overdue: true,
    })
  })

  test('a paid occurrence is never overdue', () => {
    const base = emptyState('2026-01-01')
    base.rules.push({
      id: 'rent',
      title: 'Arriendo',
      kind: 'expense',
      amount: 200,
      frequency: 'monthly',
      startDateISO: '2026-01-01',
      dayOfMonth: 15,
      pocketId: 'operating',
      category: 'Hogar',
      active: true,
    })
    const scheduled = projectCashFlow(base, {
      startDateISO: '2026-01-01',
      horizonDays: 31,
    }).timelineEvents.find((event) => event.key === 'rent:2026-01-15')!
    const state = setOccurrencePaid(base, 'rent:2026-01-15', true, scheduled, true, '2026-01-17')
    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        scope: 'paid',
        period: period('this_month', '2026-01-01', '2026-01-31', 'Enero'),
      },
      state,
      '2026-01-17',
      projectionFor(state, '2026-01-17'),
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.events).toHaveLength(1)
    expect(answer.events[0]?.recordStatus).toBe('paid')
    expect(answer.events[0]?.overdue).toBeUndefined()
  })
})

describe('buildSpecComparison', () => {
  function fullMonth(
    id: QueryPeriod['id'],
    startISO: string,
    endISO: string,
    label: string,
    direction: QueryPeriod['direction'],
  ): QueryPeriod {
    return { id, startISO, endISO, label, direction }
  }

  const DECEMBER_FULL = fullMonth('this_month', '2026-12-01', '2026-12-31', 'Diciembre', 'current')
  const NOVEMBER_FULL = fullMonth('last_month', '2026-11-01', '2026-11-30', 'Noviembre', 'past')

  test('compares two movement specs by their own periods', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado diciembre')
    state = addExpense(state, 80_000, '2026-11-03', 'Comida', 'Mercado noviembre')

    const answer = buildSpecComparison(
      { kind: 'movements', movementKind: 'expense', period: DECEMBER_FULL },
      { kind: 'movements', movementKind: 'expense', period: NOVEMBER_FULL },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer?.kind).toBe('comparison')
    if (answer?.kind !== 'comparison') return
    expect(answer.title).toBe('Gastos')
    expect(answer.overline).toBe('Diciembre vs Noviembre')
    expect(answer.current).toEqual({
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
      label: 'Diciembre',
      amount: 100_000,
      caption: '1 movimiento pagado',
    })
    expect(answer.previous).toEqual({
      period: { startISO: '2026-11-01', endISO: '2026-11-30' },
      label: 'Noviembre',
      amount: 80_000,
      caption: '1 movimiento pagado',
    })
    expect(answer.delta).toBe(20_000)
    expect(answer.deltaPercent).toBe(25)
    expect(answer.direction).toBe('up')
    expect(answer.caption).toBe('Comparado con Noviembre')
    expect(answer.scope).toBe('paid')
    expect(answer.filter).toMatchObject({
      kind: 'expense',
      scope: 'paid',
      source: 'ledger',
      period: { startISO: '2026-12-01', endISO: '2026-12-31' },
    })
  })

  test('turns an empty previous period into zero and a null percentage', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')

    const answer = buildSpecComparison(
      { kind: 'movements', movementKind: 'expense', period: DECEMBER_FULL },
      { kind: 'movements', movementKind: 'expense', period: NOVEMBER_FULL },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer?.kind).toBe('comparison')
    if (answer?.kind !== 'comparison') return
    expect(answer.previous.amount).toBe(0)
    expect(answer.previous.caption).toBe('Sin movimientos')
    expect(answer.delta).toBe(100_000)
    expect(answer.deltaPercent).toBeNull()
    expect(answer.direction).toBe('up')
  })

  test('ignores compare fields on both specs instead of recursing', () => {
    let state = emptyState()
    state = addExpense(state, 100_000, '2026-12-02', 'Comida', 'Mercado')
    state = addExpense(state, 80_000, '2026-11-03', 'Comida', 'Mercado noviembre')

    const answer = buildSpecComparison(
      {
        kind: 'movements',
        movementKind: 'expense',
        period: DECEMBER_FULL,
        compare: 'previous_period',
      },
      {
        kind: 'movements',
        movementKind: 'expense',
        period: NOVEMBER_FULL,
        compare: 'same_period_last_year',
      },
      state,
      TODAY,
      projectionFor(state),
    )

    expect(answer?.kind).toBe('comparison')
    if (answer?.kind !== 'comparison') return
    expect(answer.current.amount).toBe(100_000)
    expect(answer.previous.amount).toBe(80_000)
  })

  test('returns null when either kind is not movement-style', () => {
    const state = emptyState()
    const projection = projectionFor(state)

    expect(
      buildSpecComparison(
        { kind: 'balance' },
        { kind: 'movements', movementKind: 'expense', period: NOVEMBER_FULL },
        state,
        TODAY,
        projection,
      ),
    ).toBeNull()
    expect(
      buildSpecComparison(
        { kind: 'movements', movementKind: 'expense', period: DECEMBER_FULL },
        { kind: 'debts' },
        state,
        TODAY,
        projection,
      ),
    ).toBeNull()
  })
})
