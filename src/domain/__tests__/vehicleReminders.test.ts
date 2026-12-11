import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import type { Commitment } from '../commitments'
import type { ResolvedPayCycle } from '../payCycle'
import { buildReminderPlan } from '../reminders'
import type { FinancialState, MovementRule, Vehicle } from '../types'

function makeState(todayISO = '2026-12-10'): FinancialState {
  const s = createEmptyFinancialState(todayISO)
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

function makeCycle(): ResolvedPayCycle {
  return {
    source: 'detected',
    days: [15, 30],
    nextPaydayISO: '2026-12-15',
    previousPaydayISO: '2026-11-30',
    daysUntilNextPayday: 5,
    upcomingPaydaysISO: ['2026-12-15', '2026-12-30'],
    previousPaydaysISO: ['2026-11-30', '2026-11-15'],
  }
}

function vehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'veh-1',
    kind: 'moto',
    alias: 'Mi moto',
    plate: 'ABC12D',
    createdAtISO: '2026-01-01',
    ...overrides,
  }
}

function soatRule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'rule-soat',
    title: 'SOAT',
    kind: 'expense',
    amount: 830_000,
    frequency: 'annual',
    startDateISO: '2026-01-20',
    dayOfMonth: 20,
    pocketId: 'operating',
    category: 'Moto',
    active: true,
    vehicleId: 'veh-1',
    vehicleExpenseKind: 'soat',
    ...overrides,
  }
}

function planFor(state: FinancialState, commitments: Commitment[] = []) {
  return buildReminderPlan({
    state,
    cycle: makeCycle(),
    commitments,
    projection: { floorBreaches: [] },
    todayISO: '2026-12-10',
    enabled: true,
    hideAmounts: false,
  })
}

describe('vehicle document reminders', () => {
  test('warns today when the SOAT already expired unpaid', () => {
    const s = makeState()
    s.vehicles = [vehicle()]
    s.rules = [soatRule()]
    const plan = planFor(s)
    const reminder = plan.find((item) => item.id.startsWith('vehicle_due:'))
    expect(reminder?.dateISO).toBe('2026-12-10')
    expect(reminder?.title).toContain('vencido')
    expect(reminder?.amount).toBe(830_000)
  })

  test('warns 30 days before the next due date when nothing is overdue', () => {
    const s = makeState()
    s.vehicles = [vehicle()]
    s.rules = [soatRule()]
    s.paidOccurrenceKeys = { 'rule-soat:2026-01-20': true }
    const plan = planFor(s)
    const reminder = plan.find((item) => item.id.startsWith('vehicle_due:'))
    // Next occurrence 2027-01-20 is 41 days away: warning fires 30 days before it.
    expect(reminder?.dateISO).toBe('2026-12-21')
    expect(reminder?.title).toContain('Vence pronto')
  })

  test('stays silent for a paid occurrence far in the future', () => {
    const s = makeState()
    s.vehicles = [vehicle()]
    s.rules = [soatRule({ startDateISO: '2026-06-20', dayOfMonth: 20 })]
    s.paidOccurrenceKeys = { 'rule-soat:2026-06-20': true }
    const plan = planFor(s)
    expect(plan.some((item) => item.id.startsWith('vehicle_due:'))).toBe(false)
  })

  test('stays silent when the vehicle is archived even if a rule stayed active', () => {
    const s = makeState()
    s.vehicles = [vehicle({ archived: true })]
    s.rules = [soatRule()]
    const plan = planFor(s)
    expect(plan.some((item) => item.id.startsWith('vehicle_due:'))).toBe(false)
  })

  test('a skipped occurrence does not warn as overdue (the next one still does)', () => {
    const s = makeState()
    s.vehicles = [vehicle()]
    s.rules = [soatRule()]
    s.exceptions = {
      'rule-soat:2026-01-20': {
        key: 'rule-soat:2026-01-20',
        ruleId: 'rule-soat',
        originalDateISO: '2026-01-20',
        skipped: true,
      },
    }
    const plan = planFor(s)
    const reminder = plan.find((item) => item.id.startsWith('vehicle_due:'))
    expect(reminder?.title).toContain('Vence pronto')
    expect(reminder?.title).not.toContain('vencido')
  })
})
