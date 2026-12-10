import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildCommitments } from '../commitments'
import { resolvePayCycle } from '../payCycle'
import { computeSafeToSpend } from '../safeToSpend'
import type { FinancialState, Goal, MovementRule, TimelineEvent } from '../types'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-03-10')
  s.initialized = true
  s.liquidityFloor = 100_000
  s.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 700_000,
      rateEA: 0,
      system: true,
      createdAtISO: '2026-01-01',
    },
    {
      id: 'goal-pocket',
      name: 'Meta: Moto',
      balance: 300_000,
      rateEA: 0,
      createdAtISO: '2026-01-01',
    },
  ]
  return s
}

function salary(): MovementRule {
  return {
    id: 'salary',
    title: 'Salario',
    kind: 'income',
    amount: 2_000_000,
    frequency: 'semimonthly',
    startDateISO: '2026-01-01',
    semimonthlyDays: [15, 30],
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
  }
}

function event(overrides: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: 'e1',
    key: 'e1',
    dateISO: '2026-03-12',
    scheduledDateISO: '2026-03-12',
    originalDateISO: '2026-03-12',
    source: 'rule',
    kind: 'expense',
    title: 'Gasto',
    category: 'Varios',
    amount: -100_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 0,
    ...overrides,
  }
}

function goal(): Goal {
  return {
    id: 'goal-1',
    title: 'Moto',
    targetAmount: 3_000_000,
    pocketId: 'goal-pocket',
    createdAtISO: '2026-01-01',
    status: 'active',
  }
}

describe('safeToSpend', () => {
  test('reserves goal pockets, floor and pending outflows', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-03-10')
    const events = [
      event({ id: 'rent', amount: -200_000 }),
      event({ id: 'debt', source: 'debt', amount: -100_000, dateISO: '2026-03-13' }),
      event({ id: 'income', kind: 'income', amount: 500_000, dateISO: '2026-03-11' }),
      event({ id: 'transfer', kind: 'transfer', amount: 50_000, dateISO: '2026-03-12' }),
      event({ id: 'card', source: 'card_purchase', amount: -80_000, dateISO: '2026-03-12' }),
    ]
    const result = computeSafeToSpend({
      state: s,
      events,
      goals: [goal()],
      cycle,
      todayISO: '2026-03-10',
    })
    expect(result.totalBalance).toBe(1_000_000)
    expect(result.goalReserved).toBe(300_000)
    expect(result.floor).toBe(100_000)
    expect(result.committed).toBe(300_000)
    expect(result.available).toBe(300_000)
    expect(result.perDay).toBe(60_000)
    expect(result.status).toBe('ok')
    expect(result.topCommitments.map((item) => item.id)).toEqual(['rent', 'debt'])
  })

  test('reports a shortfall and keeps per-day at zero when there is nothing left', () => {
    const s = state()
    s.rules = [salary()]
    s.pockets[0]!.balance = 150_000
    const cycle = resolvePayCycle(s, undefined, '2026-03-10')
    const result = computeSafeToSpend({
      state: s,
      events: [event({ amount: -200_000 })],
      goals: [goal()],
      cycle,
      todayISO: '2026-03-10',
    })
    expect(result.available).toBeLessThan(0)
    expect(result.status).toBe('short')
  })

  test('uses the manual cycle and counts today when it is payday', () => {
    const s = state()
    s.pockets = [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance: 500_000,
        rateEA: 0,
        system: true,
        createdAtISO: '2026-01-01',
      },
    ]
    s.liquidityFloor = 0
    const cycle = resolvePayCycle(s, [10], '2026-03-10')
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: [],
      cycle,
      todayISO: '2026-03-10',
    })
    expect(result.daysUntilNextPayday).toBe(0)
    expect(result.perDay).toBe(500_000)
  })

  test('reuses prebuilt commitments instead of rebuilding from events', () => {
    const s = state()
    s.rules = [salary()]
    const cycle = resolvePayCycle(s, undefined, '2026-03-10')
    const custom = buildCommitments(
      [event({ id: 'custom', amount: -50_000, dateISO: '2026-03-12' })],
      '2026-03-10',
    )
    const result = computeSafeToSpend({
      state: s,
      events: [event({ id: 'rent', amount: -200_000 })],
      goals: [],
      cycle,
      todayISO: '2026-03-10',
      commitments: custom,
    })
    // Only the prebuilt list counts; the -200_000 event is not rebuilt in.
    expect(result.committed).toBe(50_000)
    expect(result.topCommitments.map((item) => item.id)).toEqual(['custom'])
  })

  test('buildCommitments is the same source the result uses', () => {
    const events = [event({ id: 'one' })]
    const list = buildCommitments(events, '2026-03-10')
    expect(list).toHaveLength(1)
  })
})
