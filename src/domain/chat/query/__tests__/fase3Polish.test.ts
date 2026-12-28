import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { buildAnswer } from '../engine'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  let state = createEmptyFinancialState('2026-12-01')
  state.initialized = true
  state.pockets = [
    { id: 'operating', name: 'Nequi', balance: 500_000, rateEA: 0, createdAtISO: '2026-12-01' },
  ]
  state.rules = [
    {
      id: 'rule-rent',
      title: 'Arriendo',
      amount: -800_000,
      kind: 'expense',
      category: 'Hogar',
      frequency: 'monthly',
      startDateISO: '2026-12-01',
      pocketId: 'operating',
      active: true,
    },
  ]
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    sourceId: 'rule-rent',
    effectiveDateISO: '2026-12-01',
    recordedDateISO: '2026-12-01',
    amount: -800_000,
    pocketDeltas: { operating: -800_000 },
    title: 'Arriendo',
    category: 'Hogar',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-05',
    recordedDateISO: '2026-12-05',
    amount: -45_000,
    pocketDeltas: { operating: -45_000 },
    title: 'D1',
    category: 'Comida',
  })
  return state
}

const DEC_PERIOD = {
  id: 'this_month' as const,
  startISO: '2026-12-01',
  endISO: '2026-12-27',
  label: 'Diciembre',
  direction: 'current' as const,
}

describe('Fase 3 events polish metadata', () => {
  test('sets filterChips and sortedByAmount when ranked by amount with limit and sourceFilter', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        limit: 5,
        sortBy: 'amount',
        sourceFilter: 'recurring',
        scope: 'paid',
        period: DEC_PERIOD,
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.filterChips).toEqual(['Top 5', 'Solo fijos'])
    expect(answer.sortedByAmount).toBe(true)
  })

  test('omits sortedByAmount and empty filterChips for default chronological events', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        scope: 'paid',
        period: DEC_PERIOD,
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('events')
    if (answer.kind !== 'events') return
    expect(answer.sortedByAmount).toBeUndefined()
    expect(answer.filterChips).toBeUndefined()
  })
})
