import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../domain/backup'
import { buildBudgetOverview } from '../../domain/budgets'
import { buildClosingSummary } from '../../domain/closing'
import { buildCommitments, committedOutflows } from '../../domain/commitments'
import { resolvePayCycle } from '../../domain/payCycle'
import { computeSafeToSpend } from '../../domain/safeToSpend'
import type { FinancialState, LedgerEntry, MovementRule, TimelineEvent } from '../../domain/types'
import {
  buildSidebarSummary,
  resolveSidebarSummary,
  type SidebarSummaryCacheEntry,
  type SidebarSummaryInputs,
} from '../sidebarSummary'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-04-02')
  s.initialized = true
  s.liquidityFloor = 0
  s.pockets = [
    {
      id: 'operating',
      name: 'Cuenta operativa',
      balance: 1_000_000,
      rateEA: 0,
      system: true,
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

function entry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e1',
    kind: 'rule_payment',
    effectiveDateISO: '2026-03-20',
    recordedDateISO: '2026-03-20',
    amount: -100_000,
    pocketDeltas: { operating: -100_000 },
    cashAffected: true,
    title: 'Gasto',
    category: 'Comida',
    ...overrides,
  }
}

function event(overrides: Partial<TimelineEvent>): TimelineEvent {
  return {
    id: 'ev1',
    key: 'ev1',
    dateISO: '2026-04-05',
    scheduledDateISO: '2026-04-05',
    originalDateISO: '2026-04-05',
    source: 'rule',
    kind: 'expense',
    title: 'Pendiente',
    category: 'Servicios',
    amount: -50_000,
    pocketId: 'operating',
    paid: false,
    skipped: false,
    isException: false,
    balanceAfter: 0,
    ...overrides,
  }
}

function inputs(): SidebarSummaryInputs {
  const s = state()
  s.rules = [salary()]
  s.ledger = [
    entry({
      id: 'in',
      effectiveDateISO: '2026-03-16',
      amount: 2_000_000,
      category: 'Ingresos',
      pocketDeltas: { operating: 2_000_000 },
    }),
    entry({ id: 'food-march', effectiveDateISO: '2026-03-18', amount: -500_000 }),
    entry({ id: 'food-april', effectiveDateISO: '2026-04-01', amount: -150_000 }),
  ]
  return {
    state: s,
    events: [
      event({ id: 'rent', title: 'Arriendo', amount: -200_000, dateISO: '2026-04-05' }),
      event({ id: 'closing-pending', scheduledDateISO: '2026-03-20', amount: -50_000 }),
    ],
    cycle: resolvePayCycle(s, undefined, '2026-04-02'),
    todayISO: '2026-04-02',
    budgets: [{ category: 'Comida', monthlyLimit: 100_000 }],
    closingsSeen: undefined,
    inboxPendingCount: 0,
    receiptsOpenCount: 0,
  }
}

describe('sidebarSummary', () => {
  test('shows a pending bill even when funded from goal savings', () => {
    const given = inputs()
    given.state.pockets.push({
      id: 'reserve',
      name: 'Reserva',
      balance: 100_000,
      rateEA: 0,
      createdAtISO: given.todayISO,
    })
    given.state.goals = [
      {
        id: 'trip',
        title: 'Viaje',
        targetAmount: 500_000,
        pocketId: 'reserve',
        createdAtISO: given.todayISO,
        status: 'active',
      },
    ]
    const summary = buildSidebarSummary({ ...given, events: [event({ pocketId: 'reserve' })] })
    expect(summary.nextCommitment).toMatchObject({ amount: 50_000, pocketId: 'reserve' })
    expect(summary.safe).toMatchObject({
      committed: 50_000,
      goalReserved: 50_000,
      available: 1_000_000,
    })
  })

  test('matches each derivation computed on its own', () => {
    const given = inputs()
    const summary = buildSidebarSummary(given)
    expect(summary.commitments).toEqual(buildCommitments(given.events, given.todayISO))
    expect(summary.safe).toEqual(
      computeSafeToSpend({
        state: given.state,
        events: given.events,
        goals: given.state.goals ?? [],
        cycle: given.cycle,
        todayISO: given.todayISO,
      }),
    )
    expect(summary.closing).toEqual(
      buildClosingSummary(given.state, given.cycle, given.events, given.todayISO),
    )
    expect(summary.budgetOverview).toEqual(
      buildBudgetOverview(given.state, given.budgets, given.todayISO),
    )
    expect(summary.budgetOverview.overCount).toBe(1)
    expect(summary.closingPending).toBe(true)
    // Next counted outflow: the April rent, ahead of payday.
    // The fixture's overdue closing-pending event is skipped here because
    // Pendientes already leads with it.
    expect(summary.nextCommitment?.id).toBe('rent')
    expect(summary.nextCommitment).toEqual(
      committedOutflows(summary.commitments, {
        todayISO: given.todayISO,
        untilISO: given.cycle.nextPaydayISO,
      }).find((commitment) => commitment.status !== 'overdue') ?? null,
    )
  })

  test('serves the identical cached object while inputs are unchanged', () => {
    const given = inputs()
    const cache: { current: SidebarSummaryCacheEntry | null } = { current: null }
    const first = resolveSidebarSummary(cache, given)
    // A fresh inputs object with the same field references is still a hit:
    // the panel content remounts per open but the provider cache must not
    // rebuild when nothing changed.
    expect(resolveSidebarSummary(cache, { ...given })).toBe(first)
    expect(resolveSidebarSummary(cache, given)).toBe(first)
  })

  test('skips the closing sweep once its period was reviewed', () => {
    const given = inputs()
    const cache: { current: SidebarSummaryCacheEntry | null } = { current: null }
    const first = resolveSidebarSummary(cache, given)
    const periodKey = first.closing?.periodKey
    expect(periodKey).toBeDefined()
    const second = resolveSidebarSummary(cache, { ...given, closingsSeen: [periodKey!] })
    expect(second).not.toBe(first)
    expect(second.closingPending).toBe(false)
    // The panel only reads the closing while pending, so a reviewed closing
    // is reported as null instead of paying its ledger sweep.
    expect(second.closing).toBeNull()
    expect(second.pendingItems.some((item) => item.kind === 'closing')).toBe(false)
  })

  test('rebuilds when state, events, cycle or budgets identity changes', () => {
    const given = inputs()
    const cache: { current: SidebarSummaryCacheEntry | null } = { current: null }
    const first = resolveSidebarSummary(cache, given)
    const variants: SidebarSummaryInputs[] = [
      { ...given, state: { ...given.state } },
      { ...given, events: [...given.events] },
      { ...given, cycle: resolvePayCycle(given.state, undefined, given.todayISO) },
      { ...given, budgets: [{ category: 'Comida', monthlyLimit: 10_000 }] },
      { ...given, inboxPendingCount: 2 },
      { ...given, receiptsOpenCount: 1 },
    ]
    for (const variant of variants) {
      expect(resolveSidebarSummary(cache, variant)).not.toBe(first)
    }
  })

  test('reports no closing before two paydays of history', () => {
    const given = inputs()
    const early: SidebarSummaryInputs = {
      ...given,
      cycle: resolvePayCycle(given.state, undefined, '2026-01-10'),
      todayISO: '2026-01-10',
    }
    const summary = buildSidebarSummary(early)
    expect(summary.closing).toBeNull()
    expect(summary.closingPending).toBe(false)
  })

  test('rebuilds when today changes', () => {
    const given = inputs()
    const cache: { current: SidebarSummaryCacheEntry | null } = { current: null }
    const first = resolveSidebarSummary(cache, given)
    const second = resolveSidebarSummary(cache, { ...given, todayISO: '2026-04-03' })
    expect(second).not.toBe(first)
  })

  test('builds pending items in priority order with counts and targets', () => {
    const given = inputs()
    const summary = buildSidebarSummary({
      ...given,
      inboxPendingCount: 3,
      receiptsOpenCount: 1,
      events: [
        event({
          id: 'late-rent',
          title: 'Arriendo',
          amount: -200_000,
          dateISO: '2026-03-20',
          scheduledDateISO: '2026-03-20',
        }),
        event({
          id: 'today-fee',
          key: 'fee:today',
          title: 'Cuota',
          amount: -50_000,
          dateISO: '2026-04-02',
          scheduledDateISO: '2026-04-02',
        }),
        ...given.events,
      ],
    })
    expect(summary.pendingItems.map((item) => item.kind)).toEqual([
      'overdue',
      'inbox',
      'receipts',
      'due_today',
      'closing',
    ])
    // The fixture's own closing-pending event is overdue too, so the row
    // groups both and leads with the larger, same-day amount.
    expect(summary.pendingItems[0]?.title).toBe('2 pagos atrasados')
    expect(summary.pendingItems[0]?.target).toEqual({
      kind: 'nested',
      tab: 'PlanTab',
      screen: 'LineaTemporalHome',
      params: {
        initialFilter: 'expense',
        initialRecordStatus: 'pending',
        initialOverdueBeforeISO: given.todayISO,
      },
    })
    expect(summary.pendingItems[1]?.target).toEqual({ kind: 'root', route: 'BandejaSheet' })
    expect(summary.pendingItems[2]?.target).toEqual({ kind: 'root', route: 'Comprobantes' })
    expect(summary.pendingItems[3]?.title).toBe('Hoy pagas Cuota')
    expect(summary.pendingItems[3]?.target).toEqual({ kind: 'movement', key: 'fee:today' })
    expect(summary.pendingItems[4]?.target).toEqual({
      kind: 'closing',
      periodKey: summary.closing?.periodKey,
    })
    // The over-budget row is sixth in priority and falls off the cap.
    expect(summary.pendingItems.some((item) => item.kind === 'budgets')).toBe(false)
  })

  test('opens one overdue payment directly and scopes grouped payments to today', () => {
    const given = inputs()
    const summary = buildSidebarSummary({
      ...given,
      events: [
        event({ key: 'late', scheduledDateISO: '2026-03-20' }),
        ...['a', 'b'].map((key) =>
          event({ key, scheduledDateISO: given.todayISO, dateISO: given.todayISO }),
        ),
      ],
    })
    expect(summary.pendingItems.find((item) => item.kind === 'overdue')?.target).toEqual({
      kind: 'movement',
      key: 'late',
    })
    expect(summary.pendingItems.find((item) => item.kind === 'due_today')?.target).toEqual({
      kind: 'nested',
      tab: 'PlanTab',
      screen: 'LineaTemporalHome',
      params: {
        initialFilter: 'expense',
        initialRecordStatus: 'pending',
        initialRange: { startISO: given.todayISO, endISO: given.todayISO, scheduled: true },
      },
    })
  })

  test('omits empty-budget and payday rows stay informational', () => {
    const given = inputs()
    given.state.rules = [salary()]
    const summary = buildSidebarSummary({ ...given, budgets: [] })
    expect(summary.budgetOverview.overCount).toBe(0)
    expect(summary.budgetOverview.unbudgeted).toEqual([])
    expect(summary.pendingItems.some((item) => item.kind === 'budgets')).toBe(false)
    expect(summary.payday.dateISO).toBe(summary.safe.nextPaydayISO)
    expect(summary.payday.daysUntil).toBe(summary.safe.daysUntilNextPayday)
  })

  test('leaves pending items empty when nothing is actionable', () => {
    const given = inputs()
    given.events = []
    given.state.ledger = []
    const summary = buildSidebarSummary({ ...given, budgets: [] })
    expect(summary.pendingItems).toEqual([])
  })
})
