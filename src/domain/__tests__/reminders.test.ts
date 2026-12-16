import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import type { Commitment } from '../commitments'
import type { ResolvedPayCycle } from '../payCycle'
import { buildReminderPlan } from '../reminders'
import type { Debt, FinancialState } from '../types'

function state(): FinancialState {
  const s = createEmptyFinancialState('2026-03-15')
  s.initialized = true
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

function cycle(nextPaydayISO = '2026-03-15'): ResolvedPayCycle {
  return {
    source: 'detected',
    days: [15, 30],
    nextPaydayISO,
    previousPaydayISO: '2026-02-28',
    daysUntilNextPayday: 0,
    upcomingPaydaysISO: [nextPaydayISO, '2026-03-30'],
    previousPaydaysISO: ['2026-02-28', '2026-02-15'],
  }
}

function commitment(overrides: Partial<Commitment> = {}): Commitment {
  return {
    id: 'c1',
    key: 'c1',
    dateISO: '2026-03-16',
    scheduledDateISO: '2026-03-16',
    title: 'Servicios',
    category: 'Servicios',
    amount: 100_000,
    direction: 'out',
    source: 'rule',
    status: 'pending',
    pocketId: 'operating',
    ...overrides,
  }
}

function card(overrides: Partial<Debt> = {}): Debt {
  return {
    id: 'card-1',
    name: 'Visa',
    kind: 'credit_card',
    balance: 1_000_000,
    monthlyPayment: 200_000,
    annualRateEA: 0.28,
    cutoffDay: 20,
    paymentDay: 5,
    extraPayments: [],
    active: true,
    ...overrides,
  }
}

const base = {
  state: state(),
  cycle: cycle(),
  commitments: [] as Commitment[],
  projection: { floorBreaches: [] },
  todayISO: '2026-03-15',
  enabled: true,
  hideAmounts: false,
}

describe('reminders', () => {
  test('an estimated date is not a payday, but known bills still matter', () => {
    const plan = buildReminderPlan({
      ...base,
      cycle: { ...cycle(), source: 'estimated' },
      commitments: [commitment()],
    })
    expect(plan.map((item) => item.kind)).toEqual(['payment_due'])
  })
  test('returns nothing when disabled', () => {
    expect(buildReminderPlan({ ...base, enabled: false })).toEqual([])
  })

  test('schedules payday and closing around the next payment', () => {
    const todayISO = '2026-03-14'
    const first = buildReminderPlan({
      ...base,
      todayISO,
      cycle: { ...cycle(), previousPaydaysISO: [] },
    })
    expect(first.some((item) => item.kind === 'closing')).toBe(false)
    const advance = buildReminderPlan({
      ...base,
      todayISO,
      cycle: { ...cycle('2026-03-30'), calendarPaydaysISO: ['2026-03-15', '2026-03-30'] },
    })
    expect(advance.find((item) => item.kind === 'closing')?.dateISO).toBe('2026-03-15')
    const plan = buildReminderPlan({
      ...base,
      todayISO: '2026-03-14',
      commitments: [
        commitment({
          id: 'salary',
          dateISO: '2026-03-15',
          scheduledDateISO: '2026-03-15',
          title: 'Salario',
          direction: 'in',
          amount: 2_000_000,
        }),
      ],
    })
    expect(plan.find((item) => item.kind === 'payday')?.dateISO).toBe('2026-03-14')
    expect(plan.find((item) => item.kind === 'payday')?.title).toBe('Mañana te pagan')
    expect(plan.find((item) => item.kind === 'payday')?.amount).toBe(2_000_000)
    expect(plan.find((item) => item.kind === 'closing')?.dateISO).toBe('2026-03-15')
  })

  test('groups pending payments the day before they are due', () => {
    const plan = buildReminderPlan({
      ...base,
      commitments: [
        commitment({ id: 'a', title: 'Arriendo', dateISO: '2026-03-16', amount: 800_000 }),
        commitment({ id: 'b', title: 'Internet', dateISO: '2026-03-16', amount: 100_000 }),
      ],
    })
    const reminder = plan.find((item) => item.kind === 'payment_due')
    expect(reminder?.dateISO).toBe('2026-03-15')
    expect(reminder?.amount).toBe(900_000)
    expect(reminder?.title).toContain('Arriendo')
    expect(reminder?.deepLink).toBe('plan')
  })

  test('warns before a credit card cutoff', () => {
    const s = state()
    s.debts = [card()]
    const plan = buildReminderPlan({ ...base, state: s })
    const reminder = plan.find((item) => item.kind === 'card_cutoff')
    expect(reminder?.dateISO).toBe('2026-03-17')
    expect(reminder?.body).toContain('Visa')
  })

  test('warns before the projected floor breach', () => {
    const plan = buildReminderPlan({
      ...base,
      projection: {
        floorBreaches: [
          {
            dateISO: '2026-03-20',
            projectedTotal: 900_000,
            liquidityFloor: 1_000_000,
            deficit: 100_000,
          },
        ],
      },
    })
    const reminder = plan.find((item) => item.kind === 'floor_breach')
    expect(reminder?.dateISO).toBe('2026-03-18')
    expect(reminder?.body).toContain('100.000')
  })

  test('adds a mark-paid action when a single rule payment is due', () => {
    const plan = buildReminderPlan({
      ...base,
      commitments: [
        commitment({
          key: 'rule-a:2026-03-16',
          ruleId: 'rule-a',
          title: 'Internet',
          dateISO: '2026-03-16',
          amount: 120_000,
        }),
      ],
    })
    const reminder = plan.find((item) => item.kind === 'payment_due')
    expect(reminder?.action).toEqual({
      type: 'mark_paid',
      occurrenceKey: 'rule-a:2026-03-16',
      ruleId: 'rule-a',
      dateISO: '2026-03-16',
      title: 'Internet',
      amount: 120_000,
    })
  })

  test('omits the action when the day groups several payments', () => {
    const plan = buildReminderPlan({
      ...base,
      commitments: [
        commitment({ key: 'a:2026-03-16', ruleId: 'a', dateISO: '2026-03-16' }),
        commitment({ key: 'b:2026-03-16', ruleId: 'b', dateISO: '2026-03-16' }),
      ],
    })
    expect(plan.find((item) => item.kind === 'payment_due')?.action).toBeUndefined()
  })

  test('omits the action for a debt payment or a rule without ruleId', () => {
    const debtPlan = buildReminderPlan({
      ...base,
      commitments: [
        commitment({
          source: 'debt',
          debtId: 'card-1',
          ruleId: undefined,
          dateISO: '2026-03-16',
        }),
      ],
    })
    expect(debtPlan.find((item) => item.kind === 'payment_due')?.action).toBeUndefined()

    const anonymousPlan = buildReminderPlan({
      ...base,
      commitments: [commitment({ ruleId: undefined, dateISO: '2026-03-16' })],
    })
    expect(anonymousPlan.find((item) => item.kind === 'payment_due')?.action).toBeUndefined()
  })

  test('marks today and overdue payments as high urgency only', () => {
    const dueToday = buildReminderPlan({
      ...base,
      commitments: [commitment({ dateISO: '2026-03-15', scheduledDateISO: '2026-03-15' })],
    })
    expect(dueToday.find((item) => item.kind === 'payment_due')?.urgency).toBe('high')

    const overdue = buildReminderPlan({
      ...base,
      commitments: [
        commitment({ dateISO: '2026-03-15', scheduledDateISO: '2026-03-14', status: 'overdue' }),
      ],
    })
    const overdueReminder = overdue.find((item) => item.kind === 'payment_due')
    expect(overdueReminder?.title).toContain('atrasados')
    expect(overdueReminder?.urgency).toBe('high')

    const dueTomorrow = buildReminderPlan({
      ...base,
      commitments: [commitment({ dateISO: '2026-03-16', scheduledDateISO: '2026-03-16' })],
    })
    expect(dueTomorrow.find((item) => item.kind === 'payment_due')?.urgency).toBeUndefined()
  })

  test('keeps urgency on payday and closing reminders default', () => {
    const plan = buildReminderPlan({ ...base })
    for (const kind of ['payday', 'closing'] as const) {
      expect(plan.find((item) => item.kind === kind)?.urgency).toBeUndefined()
    }
  })

  test('hides amounts when requested', () => {
    const plan = buildReminderPlan({
      ...base,
      hideAmounts: true,
      commitments: [
        commitment({ id: 'a', title: 'Arriendo', dateISO: '2026-03-16', amount: 800_000 }),
      ],
    })
    const reminder = plan.find((item) => item.kind === 'payment_due')
    expect(reminder?.body).not.toContain('$')
    expect(reminder?.body).toContain('Revisa el total')
  })
})
