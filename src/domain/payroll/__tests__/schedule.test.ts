import { describe, expect, test } from 'bun:test'
import type { MovementRule, PayrollProfile } from '../../types'
import { buildPayrollSchedulePlan } from '../schedule'
import type { PayrollInputs } from '../types'

function profile(overrides: Partial<PayrollProfile> = {}): PayrollProfile {
  return {
    version: 1,
    enabled: true,
    salaryMode: 'manual',
    salaryRuleIds: [],
    manualMonthlySalary: 3_000_000,
    salaryInputMode: 'gross',
    employmentStartISO: '2026-01-01',
    employmentStartSource: 'manual',
    variableMonthlyPay: 0,
    transportAllowanceMode: 'auto',
    vacationTakenByYear: {},
    vacationCarryoverDays: 0,
    parametersOverrides: {},
    cesantiasAcknowledged: {},
    dismissedPeriodKeys: [],
    schedule: {
      prima: true,
      intereses: true,
      cesantiasReminder: true,
      pocketId: 'operating',
    },
    scheduled: [],
    createdAtISO: '2026-01-01',
    updatedAtISO: '2026-01-01',
    ...overrides,
  }
}

function inputs(overrides: Partial<PayrollInputs> = {}): PayrollInputs {
  return {
    monthlySalary: 3_000_000,
    variableMonthlyPay: 0,
    employmentStartISO: '2026-01-01',
    asOfISO: '2026-12-07',
    transportAllowanceMode: 'auto',
    vacationTakenDays: 0,
    vacationCarryoverDays: 0,
    ...overrides,
  }
}

describe('buildPayrollSchedulePlan', () => {
  test('creates prima and interest rules for the next 400 days', () => {
    const plan = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(plan.upserts.map((rule) => rule.id)).toEqual([
      'payroll-prima-diciembre-2026',
      'payroll-intereses-2026',
      'payroll-prima-junio-2027',
      'payroll-prima-diciembre-2027',
    ])
    expect(plan.upserts.map((rule) => rule.startDateISO)).toEqual([
      '2026-12-20',
      '2027-01-31',
      '2027-06-30',
      '2027-12-20',
    ])
    expect(plan.upserts[0]!.amount).toBe(1_624_548)
    expect(plan.upserts[1]!.amount).toBe(389_891)
    expect(plan.upserts.every((rule) => rule.category === 'Prestaciones')).toBe(true)
    expect(plan.scheduled).toHaveLength(4)
  })

  test('is idempotent when the rules already match', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const rules: MovementRule[] = first.upserts
    const second = buildPayrollSchedulePlan({
      profile: profile({ scheduled: first.scheduled }),
      rules,
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.upserts).toEqual([])
    expect(second.deleteRuleIds).toEqual([])
    expect(second.scheduled.map((entry) => entry.periodKey)).toEqual(
      first.scheduled.map((entry) => entry.periodKey),
    )
  })

  test('respects a manual amount edit', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const rules = first.upserts.map((rule) =>
      rule.id === 'payroll-prima-diciembre-2026' ? { ...rule, amount: 2_000_000 } : rule,
    )
    const second = buildPayrollSchedulePlan({
      profile: profile({ scheduled: first.scheduled }),
      rules,
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.upserts).toEqual([])
    const entry = second.scheduled.find((item) => item.periodKey === 'prima-diciembre-2026')
    expect(entry?.amount).toBe(2_000_000)
    expect(entry?.manualOverride).toBe(true)
  })

  test('does not resurrect a rule deleted by the user', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const removedId = 'payroll-prima-diciembre-2026'
    const rules = first.upserts.filter((rule) => rule.id !== removedId)
    const second = buildPayrollSchedulePlan({
      profile: profile({ scheduled: first.scheduled }),
      rules,
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.upserts.some((rule) => rule.id === removedId)).toBe(false)
    expect(second.dismissedPeriodKeys).toContain('prima-diciembre-2026')
    expect(second.skippedDeleted).toBe(1)
  })

  test('respects a manual date change on a generated rule', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const rules = first.upserts.map((rule) =>
      rule.id === 'payroll-prima-diciembre-2026' ? { ...rule, startDateISO: '2026-12-18' } : rule,
    )
    const second = buildPayrollSchedulePlan({
      profile: profile({ scheduled: first.scheduled }),
      rules,
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.upserts).toEqual([])
    const entry = second.scheduled.find((item) => item.periodKey === 'prima-diciembre-2026')
    expect(entry?.dateISO).toBe('2026-12-18')
    expect(entry?.manualOverride).toBe(true)
  })

  test('never updates a paid occurrence', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const paidRule = first.upserts.find((rule) => rule.id === 'payroll-prima-diciembre-2026')!
    const rules = first.upserts.map((rule) =>
      rule.id === paidRule.id ? { ...rule, amount: 1 } : rule,
    )
    const second = buildPayrollSchedulePlan({
      profile: profile({ scheduled: first.scheduled }),
      rules,
      paidOccurrenceKeys: { [`${paidRule.id}:${paidRule.startDateISO}`]: true },
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.upserts).toEqual([])
    expect(second.skippedPaid).toBe(1)
    expect(second.deleteRuleIds).toEqual([])
  })

  test('removes future rules when a concept is disabled', () => {
    const first = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    const second = buildPayrollSchedulePlan({
      profile: profile({
        schedule: {
          prima: false,
          intereses: true,
          cesantiasReminder: true,
          pocketId: 'operating',
        },
        scheduled: first.scheduled,
      }),
      rules: first.upserts,
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(second.deleteRuleIds.sort()).toEqual([
      'payroll-prima-diciembre-2026',
      'payroll-prima-diciembre-2027',
      'payroll-prima-junio-2027',
    ])
    expect(second.scheduled.map((entry) => entry.concept)).toEqual(['intereses'])
  })

  test('never deletes a user-created rule when the concept is disabled', () => {
    const manual: MovementRule = {
      id: 'manual-prima',
      title: 'Prima de diciembre',
      kind: 'income',
      amount: 1_500_000,
      frequency: 'once',
      startDateISO: '2026-12-20',
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    }
    const plan = buildPayrollSchedulePlan({
      profile: profile({
        schedule: {
          prima: false,
          intereses: true,
          cesantiasReminder: true,
          pocketId: 'operating',
        },
        scheduled: [
          {
            periodKey: 'prima-diciembre-2026',
            concept: 'prima_diciembre',
            ruleId: 'manual-prima',
            amount: 1_500_000,
            dateISO: '2026-12-20',
            syncedAmount: 1_500_000,
            manualOverride: true,
          },
        ],
      }),
      rules: [manual],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(plan.deleteRuleIds).not.toContain('manual-prima')
    expect(plan.scheduled.some((entry) => entry.ruleId === 'manual-prima')).toBe(true)
  })

  test('adopts an existing manual rule instead of duplicating it', () => {
    const existing: MovementRule = {
      id: 'manual-prima',
      title: 'Prima de diciembre',
      kind: 'income',
      amount: 1_500_000,
      frequency: 'once',
      startDateISO: '2026-12-20',
      pocketId: 'operating',
      category: 'Ingresos',
      active: true,
    }
    const plan = buildPayrollSchedulePlan({
      profile: profile(),
      rules: [existing],
      paidOccurrenceKeys: {},
      todayISO: '2026-12-07',
      inputs: inputs(),
    })
    expect(plan.upserts.some((rule) => rule.id === 'manual-prima')).toBe(false)
    expect(plan.upserts.some((rule) => rule.id === 'payroll-prima-diciembre-2026')).toBe(false)
    const entry = plan.scheduled.find((item) => item.periodKey === 'prima-diciembre-2026')
    expect(entry?.ruleId).toBe('manual-prima')
    expect(entry?.manualOverride).toBe(true)
  })
})
