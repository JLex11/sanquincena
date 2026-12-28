import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { buildAnswer } from '../engine'

const TODAY = '2026-12-27'

function addExpense(
  state: FinancialState,
  amount: number,
  dateISO: string,
  category: string,
  title: string,
): FinancialState {
  return appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: dateISO,
    recordedDateISO: dateISO,
    amount: -Math.abs(amount),
    pocketDeltas: { operating: -Math.abs(amount) },
    title,
    category,
  })
}

function makeState(): FinancialState {
  let state = createEmptyFinancialState('2026-10-01')
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Nequi', balance: 500_000, rateEA: 0, createdAtISO: '2026-10-01' },
  ]
  // November
  state = addExpense(state, 100_000, '2026-11-05', 'Comida', 'D1')
  state = addExpense(state, 50_000, '2026-11-12', 'Transporte', 'Uber')
  state = addExpense(state, 80_000, '2026-11-15', 'Ocio', 'Cine')
  // December
  state = addExpense(state, 120_000, '2026-12-03', 'Comida', 'D1')
  state = addExpense(state, 80_000, '2026-12-08', 'Comida', 'Rappi')
  state = addExpense(state, 30_000, '2026-12-10', 'Transporte', 'Uber')
  state = addExpense(state, 180_000, '2026-12-12', 'Ocio', 'Concierto')
  state = addExpense(state, 40_000, '2026-12-14', 'Salud', 'Farmacia')
  return state
}

const DEC_PERIOD = {
  id: 'this_month' as const,
  startISO: '2026-12-01',
  endISO: '2026-12-27',
  label: 'Diciembre',
  direction: 'current' as const,
}

describe('Fase 2 breakdown and comparison enrichment', () => {
  test('unfiltered breakdown attaches merchant alternate, counts, averages and previous delta', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      { kind: 'breakdown', movementKind: 'expense', scope: 'paid', period: DEC_PERIOD },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.grouping).toBe('category')
    expect(answer.alternate?.grouping).toBe('merchant')
    expect(answer.alternate?.rows.length).toBeGreaterThanOrEqual(4)

    const comida = answer.rows.find((row) => row.label === 'Alimentación')
    expect(comida?.count).toBe(2)
    expect(comida?.average).toBe(100_000)
    expect(comida?.previousDeltaPercent).toBe(100)

    const ocio = answer.rows.find((row) => row.label === 'Ocio')
    expect(ocio?.count).toBe(1)
    expect(ocio?.average).toBeUndefined()
    expect(ocio?.previousDeltaPercent).toBe(125)
  })

  test('merchant breakdown attaches category alternate', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'breakdown',
        grouping: 'merchant',
        movementKind: 'expense',
        scope: 'paid',
        period: DEC_PERIOD,
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.grouping).toBe('merchant')
    expect(answer.alternate?.grouping).toBe('category')
    expect(answer.alternate?.rows.some((row) => row.label === 'Alimentación')).toBe(true)
  })

  test('category-filtered breakdown omits alternate grouping', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'breakdown',
        grouping: 'merchant',
        movementKind: 'expense',
        category: 'Comida',
        scope: 'paid',
        period: DEC_PERIOD,
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('breakdown')
    if (answer.kind !== 'breakdown') return
    expect(answer.grouping).toBe('merchant')
    expect(answer.alternate).toBeUndefined()
  })

  test('comparison answer includes top 3 drivers by category when unfiltered', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        scope: 'paid',
        period: DEC_PERIOD,
        compare: 'previous_period',
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.drivers).toHaveLength(3)
    expect(answer.drivers?.map((d) => d.label)).toEqual(['Alimentación', 'Ocio', 'Salud'])
    expect(answer.drivers?.[0]).toMatchObject({
      label: 'Alimentación',
      previousAmount: 100_000,
      currentAmount: 200_000,
      delta: 100_000,
      filter: { category: 'Alimentación' },
    })
  })

  test('comparison answer includes merchant drivers when filtered by category', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        category: 'Comida',
        scope: 'paid',
        period: DEC_PERIOD,
        compare: 'previous_period',
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('comparison')
    if (answer.kind !== 'comparison') return
    expect(answer.drivers?.map((d) => d.label)).toEqual(['Rappi', 'D1'])
    expect(answer.drivers?.[0]).toMatchObject({
      label: 'Rappi',
      previousAmount: 0,
      currentAmount: 80_000,
      delta: 80_000,
      filter: { search: 'Rappi' },
    })
  })
})
