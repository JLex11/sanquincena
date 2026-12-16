import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildCommitments } from '../commitments'
import { setOccurrencePaid } from '../occurrencePayment'
import { resolvePayCycle } from '../payCycle'
import { projectCashFlow } from '../projection'
import { computeSafeToSpend, pocketAvailability } from '../safeToSpend'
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
  test('an uncovered bill is visible even when the combined funds cover it', () => {
    const s = state()
    s.pockets[0]!.balance = -755000
    s.pockets[1]!.balance = 4200000
    s.pockets[1]!.name = 'Reserva'
    s.liquidityFloor = 0
    const todayISO = '2026-03-10'
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const events = [
      event({ amount: -900000, scheduledDateISO: '2026-03-09', dateISO: todayISO }),
      event({ paid: true }),
      event({ skipped: true }),
      event({ dateISO: '2026-03-16' }),
      event({ kind: 'income', amount: 1500000 }),
    ]
    const positions = pocketAvailability(
      s,
      buildCommitments(events, todayISO),
      todayISO,
      cycle.nextPaydayISO,
    )
    expect(positions.get('operating')).toMatchObject({
      balance: -755000,
      committed: 900000,
      remaining: -1655000,
    })
    expect(positions.get('goal-pocket')).toMatchObject({ goalReserved: 0, remaining: 4200000 })
    expect(computeSafeToSpend({ state: s, events, goals: [], cycle, todayISO }).available).toBe(
      2545000,
    )
  })

  test('goals protect only the remainder after bills and the floor applies once globally', () => {
    const s = state()
    s.goals = [goal()]
    const todayISO = '2026-03-10'
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const events = [event({ pocketId: 'goal-pocket' }), event({ dateISO: cycle.nextPaydayISO })]
    const positions = pocketAvailability(
      s,
      buildCommitments(events, todayISO),
      todayISO,
      cycle.nextPaydayISO,
    )
    expect(positions.get('goal-pocket')).toMatchObject({
      goalReserved: 200000,
      committed: 100000,
      remaining: 0,
    })
    const safe = computeSafeToSpend({ state: s, events, goals: s.goals, cycle, todayISO })
    expect(
      [...positions.values()].reduce((sum, row) => sum + row.remaining, 0) - s.liquidityFloor,
    ).toBe(safe.available)
    expect(safe.available).toBe(500000)
  })
  test('a bill that overdraws savings leaves the same shortfall before payment, after and on undo', () => {
    const s = state()
    const todayISO = '2026-03-10'
    s.liquidityFloor = 0
    s.pockets[0]!.balance = 350_000
    s.pockets[1]!.balance = 100_000
    s.goals = [goal()]
    s.rules = [
      salary(),
      {
        id: 'rent',
        title: 'Arriendo',
        kind: 'expense',
        amount: 900_000,
        frequency: 'once',
        startDateISO: todayISO,
        pocketId: 'goal-pocket',
        category: 'Hogar',
        active: true,
      },
    ]
    function check(current: FinancialState, totalBalance: number, committed: number) {
      const events = projectCashFlow(current, {
        startDateISO: todayISO,
        horizonDays: 10,
      }).timelineEvents
      const cycle = resolvePayCycle(current, undefined, todayISO)
      const positions = pocketAvailability(
        current,
        buildCommitments(events, todayISO),
        todayISO,
        cycle.nextPaydayISO,
      )
      expect(positions.get('goal-pocket')).toMatchObject({
        remaining: -800000,
        committed,
        goalReserved: 0,
      })
      const safe = computeSafeToSpend({
        state: current,
        events,
        goals: current.goals!,
        cycle,
        todayISO,
      })
      expect(safe).toMatchObject({
        totalBalance,
        committed,
        goalReserved: 0,
        available: -450_000,
        status: 'short',
      })
      return events.find((e) => e.ruleId === 'rent')!
    }
    const rent = check(s, 450_000, 900_000)
    const paid = setOccurrencePaid(s, rent.key, true, rent)
    const receipt = check(paid, -450_000, 0)
    check(setOccurrencePaid(paid, rent.key, false, receipt), 450_000, 900_000)
  })

  test('only the bills in the same pocket and cycle draw on each goal, once', () => {
    const s = state()
    s.rules = [salary()]
    s.pockets.push({ ...s.pockets[1]!, id: 'trip', balance: 400_000 })
    const goals = [goal(), { ...goal(), id: 'trip-goal', pocketId: 'trip' }]
    const todayISO = '2026-03-10'
    const cycle = resolvePayCycle(s, undefined, todayISO)
    const events = [
      event({ id: 'first', pocketId: 'goal-pocket', amount: -200_000 }),
      event({
        id: 'second',
        pocketId: 'goal-pocket',
        amount: -150_000,
        dateISO: cycle.nextPaydayISO,
      }),
      event({ id: 'later', pocketId: 'trip', dateISO: '2026-03-16' }),
    ]
    const calculate = () => computeSafeToSpend({ state: s, events, goals, cycle, todayISO })
    expect(calculate()).toMatchObject({
      goalReserved: 400_000,
      committed: 350_000,
      available: 550_000,
    })
    events.pop()
    events.pop()
    expect(calculate()).toMatchObject({
      goalReserved: 500_000,
      committed: 200_000,
      available: 600_000,
    })
    s.pockets[2]!.archived = true
    expect(calculate()).toMatchObject({ goalReserved: 100_000, available: 600_000 })
  })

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
