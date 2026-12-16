import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../backup'
import { buildClosingSummary } from '../closing'
import {
  countPaydaysBetween,
  detectSalaryRule,
  payCycleCopy,
  payPeriods,
  resolvePayCycle,
} from '../payCycle'
import { buildReminderPlan } from '../reminders'
import type { FinancialState, MovementRule } from '../types'

function stateWithRules(rules: MovementRule[]): FinancialState {
  const state = createEmptyFinancialState('2026-03-10')
  state.initialized = true
  state.rules = rules
  return state
}

function salaryRule(overrides: Partial<MovementRule> = {}): MovementRule {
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
    ...overrides,
  }
}

describe('payCycle', () => {
  test('payday separates adjacent spending ranges even with an advance or a pending deposit', () => {
    const state = stateWithRules([salaryRule()])
    const periods = (day: string) => payPeriods(resolvePayCycle(state, undefined, day), day)
    const before = periods('2026-12-14')
    expect(before.current).toEqual({ startISO: '2026-11-30', endISO: '2026-12-14' })
    expect(before.currentEndISO).toBe('2026-12-14')
    const payday = periods('2026-12-15')
    expect(payday.previous).toEqual(before.current)
    expect(payday.current).toEqual({ startISO: '2026-12-15', endISO: '2026-12-15' })
    expect(payday.currentEndISO).toBe('2026-12-29')
    state.paidOccurrenceKeys['salary:2026-12-15'] = true
    expect(periods('2026-12-14')).toEqual(before)
    expect(periods('2026-12-15')).toEqual(payday)
    expect(periods('2026-12-16').previous).toEqual(before.current)
  })

  test('manual payroll boundaries cover a leap day and the year change', () => {
    const periods = (day: string) => payPeriods(resolvePayCycle({ rules: [] }, [15, 30], day), day)
    expect(periods('2028-03-15').previous).toEqual({ startISO: '2028-02-29', endISO: '2028-03-14' })
    expect(periods('2027-01-01').current).toEqual({ startISO: '2026-12-30', endISO: '2027-01-01' })
  })

  test('a weekly salary has no closing before its second scheduled payday', () => {
    const state = stateWithRules([salaryRule({ frequency: 'weekly', startDateISO: '2026-12-15' })])
    const periods = (day: string) => payPeriods(resolvePayCycle(state, undefined, day), day)
    expect(periods('2026-12-14').current).toBeUndefined()
    expect(periods('2026-12-15').previous).toBeUndefined()
    expect(periods('2026-12-22').previous).toEqual({ startISO: '2026-12-15', endISO: '2026-12-21' })
  })

  test('confirming the salary starts the new cycle without moving the previous closing', () => {
    const state = stateWithRules([salaryRule()])
    const today = '2026-03-15'
    const pending = resolvePayCycle(state, undefined, today)
    expect(pending.daysUntilNextPayday).toBe(0)
    state.paidOccurrenceKeys['salary:2026-03-15'] = true
    const paid = resolvePayCycle(state, undefined, today)
    expect(paid.nextPaydayISO).toBe('2026-03-30')
    expect(paid.daysUntilNextPayday).toBe(15)
    expect(paid.previousPaydayISO).toBe(today)
    expect(paid.previousPaydaysISO.slice(0, 2)).toEqual([today, '2026-02-28'])
    const before = buildClosingSummary(state, pending, [], today)
    expect(before?.periodKey).toBe('2026-02-28:2026-03-15')
    expect(buildClosingSummary(state, paid, [], today)).toEqual(before)
    const reminders = buildReminderPlan({
      state,
      cycle: paid,
      commitments: [],
      projection: { floorBreaches: [] },
      todayISO: today,
      enabled: true,
      hideAmounts: false,
    })
    expect(reminders.some((r) => r.kind === 'payday')).toBe(false)
    delete state.paidOccurrenceKeys['salary:2026-03-15']
    expect(resolvePayCycle(state, undefined, today)).toEqual(pending)
  })

  test('an advance removes the incoming payment without closing a period before its date', () => {
    const state = stateWithRules([salaryRule()])
    state.paidOccurrenceKeys['salary:2026-03-15'] = true
    const paid = resolvePayCycle(state, undefined, '2026-03-14')
    expect(paid.previousPaydayISO).toBe('2026-02-28')
    expect(paid.upcomingPaydaysISO[0]).toBe('2026-03-30')
    expect(paid.daysUntilNextPayday).toBe(16)
  })

  test('skips an omitted weekly occurrence and leaves manual paydays unchanged', () => {
    const state = stateWithRules([salaryRule({ frequency: 'weekly', startDateISO: '2026-03-02' })])
    const key = 'salary:2026-03-16'
    state.exceptions[key] = { key, ruleId: 'salary', originalDateISO: '2026-03-16', skipped: true }
    const cycle = resolvePayCycle(state, [16], '2026-03-16')
    expect(cycle.nextPaydayISO).toBe('2026-03-23')
    expect(cycle.daysUntilNextPayday).toBe(7)
    expect(resolvePayCycle({ rules: [] }, [16], '2026-03-16').daysUntilNextPayday).toBe(0)
  })

  test('the last salary does not reappear through the manual fallback on the same day', () => {
    const state = stateWithRules([salaryRule({ endDateISO: '2026-03-15' })])
    state.paidOccurrenceKeys['salary:2026-03-15'] = true
    const cycle = resolvePayCycle(state, [15, 30], '2026-03-15')
    expect(cycle.nextPaydayISO).toBe('2026-03-30')
    expect(cycle.previousPaydayISO).toBe('2026-03-15')
  })
  test('detects the salary rule over smaller incomes', () => {
    const state = stateWithRules([
      salaryRule({
        id: 'small',
        title: 'Venta',
        amount: 200_000,
        frequency: 'monthly',
        dayOfMonth: 5,
      }),
      salaryRule(),
    ])
    expect(detectSalaryRule(state)?.id).toBe('salary')
  })

  test('resolves a semimonthly cycle and clamps February', () => {
    const cycle = resolvePayCycle(stateWithRules([salaryRule()]), undefined, '2026-03-10')
    expect(cycle.source).toBe('detected')
    expect(cycle.days).toEqual([15, 30])
    expect(cycle.nextPaydayISO).toBe('2026-03-15')
    expect(cycle.previousPaydayISO).toBe('2026-02-28')
    expect(cycle.daysUntilNextPayday).toBe(5)
    expect(cycle.upcomingPaydaysISO.slice(0, 3)).toEqual(['2026-03-15', '2026-03-30', '2026-04-15'])
  })

  test('uses the rule calendar, not the day list, when the rule starts later', () => {
    const rule = salaryRule({ startDateISO: '2026-06-01', semimonthlyDays: [15, 30] })
    const cycle = resolvePayCycle(stateWithRules([rule]), undefined, '2026-03-10')
    expect(cycle.nextPaydayISO).toBe('2026-06-15')
    expect(cycle.upcomingPaydaysISO[0]).toBe('2026-06-15')
  })

  test('falls back to manual days and then to the 30th', () => {
    const manual = resolvePayCycle(stateWithRules([]), [15, 30], '2026-03-10')
    expect(manual.source).toBe('manual')
    expect(manual.nextPaydayISO).toBe('2026-03-15')

    const estimated = resolvePayCycle(stateWithRules([]), undefined, '2026-03-10')
    expect(estimated.source).toBe('estimated')
    expect(estimated.days).toEqual([30])
    expect(estimated.nextPaydayISO).toBe('2026-03-30')
  })

  test('describes the cycle without assuming a biweekly pay', () => {
    expect(payCycleCopy({ days: [15, 30] })).toEqual({
      noun: 'quincena',
      demonstrative: 'esta quincena',
    })
    expect(payCycleCopy({ days: [5] })).toEqual({ noun: 'mes', demonstrative: 'este mes' })
    expect(payCycleCopy({ days: [15, 15] })).toEqual({ noun: 'mes', demonstrative: 'este mes' })
    expect(payCycleCopy({ days: [] })).toEqual({ noun: 'ciclo', demonstrative: 'este ciclo' })
  })

  test('falls back to the previous month for a monthly rule that starts later', () => {
    const rule = salaryRule({
      frequency: 'monthly',
      startDateISO: '2026-03-10',
      dayOfMonth: 5,
      semimonthlyDays: undefined,
    })
    const cycle = resolvePayCycle(stateWithRules([rule]), undefined, '2026-03-10')
    expect(cycle.nextPaydayISO).toBe('2026-04-05')
    expect(cycle.previousPaydayISO).toBe('2026-03-05')
  })

  test('handles weekly cycles anchored to the rule start', () => {
    const rule = salaryRule({
      frequency: 'weekly',
      startDateISO: '2026-03-02',
      semimonthlyDays: undefined,
    })
    const cycle = resolvePayCycle(stateWithRules([rule]), undefined, '2026-03-10')
    expect(cycle.nextPaydayISO).toBe('2026-03-16')
    expect(cycle.previousPaydayISO).toBe('2026-03-09')
    expect(cycle.days).toEqual([])
    expect(countPaydaysBetween(cycle, '2026-03-10', '2026-03-31')).toBe(3)
  })

  test('ignores an ended salary rule', () => {
    const rule = salaryRule({ endDateISO: '2026-02-01' })
    const cycle = resolvePayCycle(stateWithRules([rule]), undefined, '2026-03-10')
    expect(cycle.source).toBe('estimated')
  })
})
