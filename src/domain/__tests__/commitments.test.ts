import { describe, expect, test } from 'bun:test'
import { buildCommitments, committedOutflows } from '../commitments'
import type { TimelineEvent } from '../types'

function event(overrides: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: 'e1',
    key: 'e1',
    dateISO: '2026-03-12',
    scheduledDateISO: '2026-03-12',
    originalDateISO: '2026-03-12',
    source: 'rule',
    kind: 'expense',
    title: 'Arriendo',
    category: 'Vivienda',
    amount: -800_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 1_000_000,
    ...overrides,
  }
}

describe('commitments', () => {
  test('normalizes direction, status and absolute amount', () => {
    const list = buildCommitments(
      [
        event({ id: 'out', amount: -800_000 }),
        event({ id: 'in', kind: 'income', amount: 2_000_000 }),
        event({ id: 'move', kind: 'transfer', amount: 100_000, toPocketId: 'remunerated' }),
        event({ id: 'paid', paid: true }),
        event({ id: 'skipped', skipped: true }),
        event({ id: 'overdue', scheduledDateISO: '2026-03-01' }),
      ],
      '2026-03-10',
    )
    const byId = new Map(list.map((item) => [item.id, item]))
    expect(byId.get('out')?.direction).toBe('out')
    expect(byId.get('out')?.amount).toBe(800_000)
    expect(byId.get('in')?.direction).toBe('in')
    expect(byId.get('move')?.direction).toBe('move')
    expect(byId.get('paid')?.status).toBe('paid')
    expect(byId.get('overdue')?.status).toBe('overdue')
    expect(list.some((item) => item.id === 'skipped')).toBe(false)
  })

  test('sorts by date with outflows first and filters the range', () => {
    const list = buildCommitments(
      [
        event({ id: 'later', dateISO: '2026-03-20' }),
        event({ id: 'same-in', dateISO: '2026-03-12', kind: 'income', amount: 500_000 }),
        event({ id: 'same-out', dateISO: '2026-03-12' }),
      ],
      '2026-03-10',
      { fromISO: '2026-03-11', toISO: '2026-03-20' },
    )
    expect(list.map((item) => item.id)).toEqual(['same-out', 'same-in', 'later'])
  })

  test('committed outflows exclude card purchases, scenarios, transfers and goal pockets', () => {
    const list = buildCommitments(
      [
        event({ id: 'rent' }),
        event({ id: 'card', source: 'card_purchase', amount: -100_000 }),
        event({ id: 'scenario', source: 'scenario', amount: -50_000 }),
        event({ id: 'move', kind: 'transfer', amount: 20_000 }),
        event({ id: 'in', kind: 'income', amount: 100_000 }),
        event({ id: 'goal', pocketId: 'goal-pocket' }),
        event({ id: 'paid', paid: true }),
      ],
      '2026-03-10',
    )
    const outflows = committedOutflows(list, {
      todayISO: '2026-03-10',
      untilISO: '2026-03-31',
      excludedPocketIds: new Set(['goal-pocket']),
    })
    expect(outflows.map((item) => item.id)).toEqual(['rent'])
  })
})
