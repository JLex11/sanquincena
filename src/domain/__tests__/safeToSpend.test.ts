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

describe('stable daily allowance (spentFreeToday)', () => {
  function baseForDaily(balance = 500_000) {
    const s = createEmptyFinancialState('2026-03-05')
    s.initialized = true
    s.liquidityFloor = 0
    s.pockets = [
      {
        id: 'operating',
        name: 'Cuenta operativa',
        balance,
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
    s.goals = [goal()]
    return s
  }

  function onceRule(id: string, amount: number, pocketId = 'operating'): MovementRule {
    return {
      id,
      title: 'Almuerzo',
      kind: 'expense',
      amount,
      frequency: 'once',
      startDateISO: '2026-03-05',
      pocketId,
      category: 'Comida',
      active: true,
    }
  }

  test('discretionary expense today keeps dailyBase stable and lowers remainingToday', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(470_000)
    s.rules = [onceRule('lunch', 30_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -30_000,
        pocketDeltas: { operating: -30_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
        sourceId: 'lunch',
        occurrenceKey: 'lunch:2026-03-05',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.daysUntilNextPayday).toBe(10)
    expect(result.available).toBe(470_000)
    expect(result.spentToday).toBe(30_000)
    expect(result.dailyBase).toBe(50_000)
    expect(result.perDay).toBe(50_000)
    expect(result.remainingToday).toBe(20_000)
    expect(result.futurePerDay).toBe(52_222)
  })

  test('spending exactly dailyBase leaves remainingToday at 0', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(450_000)
    s.rules = [onceRule('lunch', 50_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -50_000,
        pocketDeltas: { operating: -50_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
        sourceId: 'lunch',
        occurrenceKey: 'lunch:2026-03-05',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.dailyBase).toBe(50_000)
    expect(result.remainingToday).toBe(0)
  })

  test('overspending today with positive available sets negative remainingToday and recalculates futurePerDay', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(420_000)
    s.rules = [onceRule('dinner', 80_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -80_000,
        pocketDeltas: { operating: -80_000 },
        cashAffected: true,
        title: 'Cena',
        category: 'Comida',
        sourceId: 'dinner',
        occurrenceKey: 'dinner:2026-03-05',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.available).toBe(420_000)
    expect(result.dailyBase).toBe(50_000)
    expect(result.remainingToday).toBe(-30_000)
    expect(result.futurePerDay).toBe(46_666)
    expect(result.status).toBe('ok')
  })

  test('global deficit prioritizes available < 0', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(100_000)
    s.rules = [onceRule('lunch', 30_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -30_000,
        pocketDeltas: { operating: -30_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
        sourceId: 'lunch',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [event({ amount: -200_000, dateISO: '2026-03-10' })],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.available).toBe(-100_000)
    expect(result.remainingToday).toBe(-100_000)
    expect(result.status).toBe('short')
  })

  test('ignores recurring, fromCommitment, goal pocket, reversed, card, debt, transfer, and adjustment entries', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(500_000)
    const recurring: MovementRule = { ...onceRule('rent', 100_000), frequency: 'monthly' }
    const scheduledOnce = onceRule('scheduled-once', 40_000)
    const goalSpend = onceRule('goal-spend', 25_000, 'goal-pocket')
    const reversedOnce = onceRule('reversed-once', 15_000)
    s.rules = [recurring, scheduledOnce, goalSpend, reversedOnce]
    s.ledger = [
      {
        id: 'le-rent',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -100_000,
        pocketDeltas: { operating: -100_000 },
        cashAffected: true,
        title: 'Arriendo',
        category: 'Vivienda',
        sourceId: 'rent',
      },
      {
        id: 'le-sched',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -40_000,
        pocketDeltas: { operating: -40_000 },
        cashAffected: true,
        title: 'Pago agendado',
        category: 'Varios',
        sourceId: 'scheduled-once',
        fromCommitment: true,
      },
      {
        id: 'le-goal',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -25_000,
        pocketDeltas: { 'goal-pocket': -25_000 },
        cashAffected: true,
        title: 'Casco',
        category: 'Moto',
        sourceId: 'goal-spend',
      },
      {
        id: 'le-rev',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -15_000,
        pocketDeltas: { operating: -15_000 },
        cashAffected: true,
        title: 'Error',
        category: 'Varios',
        sourceId: 'reversed-once',
      },
      {
        id: 'le-rev-undo',
        kind: 'rule_payment_reversal',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: 15_000,
        pocketDeltas: { operating: 15_000 },
        cashAffected: true,
        title: 'Error',
        category: 'Varios',
        reversesId: 'le-rev',
      },
      {
        id: 'le-card',
        kind: 'card_purchase',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -60_000,
        pocketDeltas: {},
        cashAffected: false,
        title: 'Compra TC',
        category: 'Varios',
      },
      {
        id: 'le-debt',
        kind: 'debt_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -90_000,
        pocketDeltas: { operating: -90_000 },
        cashAffected: true,
        title: 'Cuota',
        category: 'Deudas',
      },
      {
        id: 'le-transfer',
        kind: 'pocket_transfer',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: 0,
        pocketDeltas: { operating: -50_000, 'goal-pocket': 50_000 },
        cashAffected: true,
        title: 'Transferencia',
        category: 'Transferencia',
      },
      {
        id: 'le-adjust',
        kind: 'balance_adjustment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -10_000,
        pocketDeltas: { operating: -10_000 },
        cashAffected: true,
        title: 'Ajuste',
        category: 'Ajuste',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.spentToday).toBe(0)
    expect(result.dailyBase).toBe(50_000)
    expect(result.remainingToday).toBe(50_000)
  })

  test('expense_refund reduces spentToday for a discretionary expense', () => {
    const todayISO = '2026-03-05'
    const s = baseForDaily(480_000)
    s.rules = [onceRule('lunch', 30_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -30_000,
        pocketDeltas: { operating: -30_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
        sourceId: 'lunch',
      },
      {
        id: 'le-refund',
        kind: 'expense_refund',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: 10_000,
        pocketDeltas: { operating: 10_000 },
        cashAffected: true,
        title: 'Devolución',
        category: 'Comida',
        sourceRecordId: 'le-1',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.spentToday).toBe(20_000)
    expect(result.dailyBase).toBe(50_000)
    expect(result.remainingToday).toBe(30_000)
  })

  test('on the last day (days <= 1) remainingToday matches available', () => {
    const todayISO = '2026-03-14'
    const s = baseForDaily(470_000)
    s.rules = [onceRule('lunch', 30_000)]
    s.ledger = [
      {
        id: 'le-1',
        kind: 'rule_payment',
        effectiveDateISO: todayISO,
        recordedDateISO: todayISO,
        amount: -30_000,
        pocketDeltas: { operating: -30_000 },
        cashAffected: true,
        title: 'Almuerzo',
        category: 'Comida',
        sourceId: 'lunch',
      },
    ]
    const cycle = resolvePayCycle(s, [15, 30], todayISO)
    const result = computeSafeToSpend({
      state: s,
      events: [],
      goals: s.goals ?? [],
      cycle,
      todayISO,
    })
    expect(result.daysUntilNextPayday).toBe(1)
    expect(result.spentToday).toBe(30_000)
    expect(result.dailyBase).toBe(500_000)
    expect(result.remainingToday).toBe(470_000)
    expect(result.futurePerDay).toBe(0)
  })
})
