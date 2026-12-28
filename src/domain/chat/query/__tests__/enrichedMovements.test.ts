import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { Budget, FinancialState } from '../../../types'
import { buildAnswer } from '../engine'

const TODAY = '2026-12-27'

function addExpense(
  state: FinancialState,
  amount: number,
  dateISO: string,
  category: string,
  title: string,
  pocketId: string = 'operating',
): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount: -Math.abs(amount),
    pocketDeltas: { [pocketId]: -Math.abs(amount) },
    title,
    category,
  })
}

function makeRichState(): FinancialState {
  let state = createEmptyFinancialState('2026-10-01')
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Nequi', balance: 500_000, rateEA: 0, createdAtISO: '2026-10-01' },
    { id: 'cash', name: 'Efectivo', balance: 100_000, rateEA: 0, createdAtISO: '2026-10-01' },
  ]
  // Previous month (November)
  state = addExpense(state, 100_000, '2026-11-05', 'Comida', 'D1')
  state = addExpense(state, 100_000, '2026-11-18', 'Comida', 'Éxito')
  state = addExpense(state, 80_000, '2026-11-10', 'Transporte', 'Uber')
  // Current month (December)
  state = addExpense(state, 120_000, '2026-12-03', 'Comida', 'D1')
  state = addExpense(state, 80_000, '2026-12-10', 'Comida', 'Rappi')
  state = addExpense(state, 100_000, '2026-12-20', 'Comida', 'Éxito')
  state = addExpense(state, 100_000, '2026-12-12', 'Transporte', 'Uber', 'cash')
  return state
}

describe('enriched movements answer context', () => {
  test('category-filtered movements include contextual title, merchant breakdown, share, delta, average, budget, and weekly activity', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })
    const budgets: Budget[] = [{ category: 'Comida', monthlyLimit: 400_000 }]

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        category: 'Comida',
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: '2026-12-27',
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
      budgets,
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Gastos · Alimentación')
    expect(answer.amount).toBe(300_000)
    expect(answer.detail?.kind).toBe('movements')
    if (answer.detail?.kind !== 'movements') return

    expect(answer.detail.rowsHeading).toBe('Por comercio')
    expect(answer.detail.rowsShowShares).toBe(true)
    expect(answer.detail.rows.map((r) => r.label)).toEqual(['D1', 'Éxito', 'Rappi'])
    expect(answer.detail.rows[0]?.filter?.search).toBe('D1')

    expect(answer.detail.shareOfTotal).toEqual({
      percent: 75,
      totalAmount: 400_000,
      label: 'de tus gastos',
    })
    expect(answer.detail.averagePerMovement).toBe(100_000)
    expect(answer.detail.previousDelta).toEqual({
      amount: 100_000,
      percent: 50,
      previousLabel: '1–27 nov',
      direction: 'up',
    })
    expect(answer.detail.budget).toEqual({
      limit: 400_000,
      spent: 300_000,
      remaining: 100_000,
      ratio: 0.75,
      status: 'ok',
    })
    expect(answer.detail.activity?.granularity).toBe('week')
    expect(answer.detail.activity?.buckets.length).toBeGreaterThanOrEqual(4)
  })

  test('short period produces daily activity and multi-month period produces monthly activity', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const shortAnswer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        scope: 'paid',
        period: {
          id: 'custom',
          startISO: '2026-12-01',
          endISO: '2026-12-10',
          label: '1–10 dic',
          direction: 'past',
        },
      },
      state,
      TODAY,
      projection,
    )
    expect(shortAnswer.kind).toBe('metric')
    if (shortAnswer.kind === 'metric' && shortAnswer.detail?.kind === 'movements') {
      expect(shortAnswer.detail.activity?.granularity).toBe('day')
      expect(shortAnswer.detail.activity?.buckets.length).toBe(10)
    }

    const multiMonthAnswer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        scope: 'paid',
        period: {
          id: 'custom',
          startISO: '2026-10-01',
          endISO: '2026-12-27',
          label: 'Oct–Dic',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )
    expect(multiMonthAnswer.kind).toBe('metric')
    if (multiMonthAnswer.kind === 'metric' && multiMonthAnswer.detail?.kind === 'movements') {
      expect(multiMonthAnswer.detail.activity?.granularity).toBe('month')
      expect(multiMonthAnswer.detail.activity?.buckets.length).toBe(3)
    }
  })

  test('search-filtered movements show recent movements without shares', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        search: 'Rappi',
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: '2026-12-27',
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric') return
    expect(answer.title).toBe('Gastos · Rappi')
    expect(answer.detail?.kind).toBe('movements')
    if (answer.detail?.kind !== 'movements') return
    expect(answer.detail.rowsHeading).toBe('Movimientos recientes')
    expect(answer.detail.rowsShowShares).toBe(false)
    expect(answer.detail.rows).toHaveLength(1)
    expect(answer.detail.rows[0]?.label).toBe('Rappi')
  })

  test('pocket, sourceFilter, excludeCategory and minAmount populate filterChips', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        category: 'Comida',
        pocketId: 'operating',
        sourceFilter: 'once',
        excludeCategory: 'Transporte',
        minAmount: 50_000,
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: '2026-12-27',
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric' || answer.detail?.kind !== 'movements') return
    expect(answer.detail.filterChips).toEqual([
      'Desde Nequi',
      'Solo puntuales',
      'Sin Transporte',
      '≥ $50K',
    ])
  })

  test('unfiltered movements keep base title and category breakdown with shares', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: '2026-12-27',
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind !== 'metric' || answer.detail?.kind !== 'movements') return
    expect(answer.title).toBe('Gastos')
    expect(answer.detail.rowsHeading).toBe('Por categoría')
    expect(answer.detail.rowsShowShares).toBe(true)
    expect(answer.detail.rows[0]?.filter?.category).toBe('Alimentación')
  })

  test('buildTrend includes category suffix in title', () => {
    const state = makeRichState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'trend',
        movementKind: 'expense',
        category: 'Comida',
        scope: 'paid',
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('trend')
    if (answer.kind !== 'trend') return
    expect(answer.title).toBe('Tendencia · Alimentación')
  })
})
