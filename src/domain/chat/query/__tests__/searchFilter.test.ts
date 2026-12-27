import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../backup'
import { appendLedgerEntry } from '../../../ledger'
import { projectCashFlow } from '../../../projection'
import type { FinancialState } from '../../../types'
import { buildAnswer } from '../engine'

const TODAY = '2026-12-27'

function makeState(): FinancialState {
  let state = createEmptyFinancialState(TODAY)
  state.initialized = true
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-25',
    recordedDateISO: '2026-12-25',
    amount: -38_000,
    pocketDeltas: { operating: -38_000 },
    title: 'Pedido Rappi',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-25',
    recordedDateISO: '2026-12-25',
    amount: -22_000,
    pocketDeltas: { operating: -22_000 },
    title: 'Café Árabe',
    category: 'Comida',
  })
  state = appendLedgerEntry(state, {
    kind: 'rule_payment',
    effectiveDateISO: '2026-12-26',
    recordedDateISO: '2026-12-26',
    amount: -50_000,
    pocketDeltas: { operating: -50_000 },
    title: 'Rappi Turbo',
    category: 'Comida',
  })
  return state
}

describe('QueryEngine search filter', () => {
  test('filters movements by merchant case-insensitively on antier custom period', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        search: 'rappi',
        scope: 'paid',
        period: {
          id: 'custom',
          startISO: '2026-12-25',
          endISO: '2026-12-25',
          label: 'Antier',
          direction: 'past',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('metric')
    if (answer.kind === 'metric') {
      expect(answer.amount).toBe(38_000)
      expect(answer.title).toBe('Gastos · rappi')
      expect(answer.filter.search).toBe('rappi')
    }
  })

  test('matches accented titles when search omits accents', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'events',
        movementKind: 'expense',
        search: 'cafe arabe',
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: TODAY,
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('events')
    if (answer.kind === 'events') {
      expect(answer.events.length).toBe(1)
      expect(answer.events[0]?.title).toBe('Café Árabe')
      expect(answer.total).toBe(22_000)
      expect(answer.filter.search).toBe('cafe arabe')
    }
  })

  test('returns clarify including search term when nothing matches', () => {
    const state = makeState()
    const projection = projectCashFlow(state, { startDateISO: TODAY, horizonDays: 30 })

    const answer = buildAnswer(
      {
        kind: 'movements',
        movementKind: 'expense',
        search: 'Uber',
        scope: 'paid',
        period: {
          id: 'this_month',
          startISO: '2026-12-01',
          endISO: TODAY,
          label: 'Diciembre',
          direction: 'current',
        },
      },
      state,
      TODAY,
      projection,
    )

    expect(answer.kind).toBe('clarify')
    if (answer.kind === 'clarify') {
      expect(answer.title).toBe('Sin movimientos · Uber')
    }
  })
})
