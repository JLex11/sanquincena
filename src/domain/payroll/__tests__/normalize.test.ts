import { describe, expect, test } from 'bun:test'
import type { PayrollProfile } from '../../types'
import { normalizePayrollProfile } from '../normalize'

function validProfile(): PayrollProfile {
  return {
    version: 1,
    enabled: true,
    salaryMode: 'manual',
    salaryRuleIds: ['a', 'a', 'b'],
    manualMonthlySalary: 3_000_000,
    salaryInputMode: 'gross',
    employmentStartISO: '2026-01-01',
    employmentStartSource: 'manual',
    variableMonthlyPay: 0,
    transportAllowanceMode: 'auto',
    vacationTakenByYear: { '2026': 3 },
    vacationCarryoverDays: 2,
    parametersOverrides: { '2026': { smmlv: 2_000_000 } },
    cesantiasAcknowledged: { 'cesantias-2026': '2027-02-14' },
    dismissedPeriodKeys: [],
    schedule: {
      prima: true,
      intereses: true,
      cesantiasReminder: true,
      pocketId: 'operating',
    },
    scheduled: [
      {
        periodKey: 'prima-diciembre-2026',
        concept: 'prima_diciembre',
        ruleId: 'payroll-prima-diciembre-2026',
        amount: 1_000_000,
        dateISO: '2026-12-20',
        syncedAmount: 1_000_000,
      },
    ],
    createdAtISO: '2026-01-01',
    updatedAtISO: '2026-01-01',
  }
}

describe('normalizePayrollProfile', () => {
  test('keeps a valid profile and removes duplicate rule ids', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      dismissedPeriodKeys: ['prima-junio-2026', 'prima-junio-2026'],
    })
    expect(normalized).not.toBeUndefined()
    expect(normalized?.salaryRuleIds).toEqual(['a', 'b'])
    expect(normalized?.vacationTakenByYear['2026']).toBe(3)
    expect(normalized?.parametersOverrides['2026']?.smmlv).toBe(2_000_000)
    expect(normalized?.scheduled).toHaveLength(1)
    expect(normalized?.dismissedPeriodKeys).toEqual(['prima-junio-2026'])
  })

  test('clamps corrupt magnitudes before they reach the serializer', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      manualMonthlySalary: 1e300,
      variableMonthlyPay: 1e300,
      scheduled: [
        {
          periodKey: 'prima-diciembre-2026',
          concept: 'prima_diciembre',
          ruleId: 'payroll-prima-diciembre-2026',
          amount: 1e300,
          dateISO: '2026-12-20',
          syncedAmount: 1e300,
        },
      ],
    })
    expect(normalized?.manualMonthlySalary).toBe(1_000_000_000_000)
    expect(normalized?.variableMonthlyPay).toBe(1_000_000_000_000)
    expect(normalized?.scheduled[0]?.amount).toBe(1_000_000_000_000)
    expect(normalized?.scheduled[0]?.syncedAmount).toBe(1_000_000_000_000)
  })

  test('drops the whole profile when the employment start is invalid', () => {
    expect(
      normalizePayrollProfile({ ...validProfile(), employmentStartISO: 'not-a-date' }),
    ).toBeUndefined()
    expect(
      normalizePayrollProfile({ ...validProfile(), employmentStartISO: '2026-02-31' }),
    ).toBeUndefined()
    expect(normalizePayrollProfile(null)).toBeUndefined()
    expect(normalizePayrollProfile({ version: 2 })).toBeUndefined()
  })

  test('filters invalid scheduled entries and clamps negative amounts', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      variableMonthlyPay: -100,
      scheduled: [
        { periodKey: 'bad', concept: 'prima_junio', ruleId: 'x', amount: 1, dateISO: 'nope' },
        {
          periodKey: 'good',
          concept: 'intereses',
          ruleId: 'payroll-intereses-2026',
          amount: -5,
          dateISO: '2027-01-31',
          syncedAmount: -1,
        },
      ],
    })
    expect(normalized?.variableMonthlyPay).toBe(0)
    expect(normalized?.scheduled).toHaveLength(1)
    expect(normalized?.scheduled[0]?.amount).toBe(0)
    expect(normalized?.scheduled[0]?.syncedAmount).toBe(0)
  })

  test('fills safe defaults for missing optional groups', () => {
    const normalized = normalizePayrollProfile({
      version: 1,
      employmentStartISO: '2026-01-01',
    })
    expect(normalized?.salaryMode).toBe('manual')
    expect(normalized?.salaryInputMode).toBe('gross')
    expect(normalized?.transportAllowanceMode).toBe('auto')
    expect(normalized?.schedule).toEqual({
      prima: true,
      intereses: true,
      cesantiasReminder: true,
      pocketId: 'operating',
    })
    expect(normalized?.scheduled).toEqual([])
  })

  test('keeps a valid salary history sorted ascending', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      salaryHistory: [
        { effectiveFromISO: '2026-04-01', monthlyAmount: 3_600_000 },
        { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
      ],
    })
    expect(normalized?.salaryHistory).toEqual([
      { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
      { effectiveFromISO: '2026-04-01', monthlyAmount: 3_600_000 },
    ])
  })

  test('filters corrupt salary history entries without losing the profile', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      salaryHistory: [
        { effectiveFromISO: 'not-a-date', monthlyAmount: 3_000_000 },
        { effectiveFromISO: '2026-02-01', monthlyAmount: 0 },
        { effectiveFromISO: '2026-03-01', monthlyAmount: -100 },
        'junk',
        { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
      ],
    })
    expect(normalized).not.toBeUndefined()
    expect(normalized?.employmentStartISO).toBe('2026-01-01')
    expect(normalized?.salaryHistory).toEqual([
      { effectiveFromISO: '2026-01-01', monthlyAmount: 3_000_000 },
    ])
  })

  test('omits the salary history when every entry is corrupt', () => {
    const normalized = normalizePayrollProfile({
      ...validProfile(),
      salaryHistory: [{ effectiveFromISO: '2026-02-31', monthlyAmount: 0 }],
    })
    expect(normalized).not.toBeUndefined()
    expect(normalized?.salaryHistory).toBeUndefined()
  })

  test('leaves salaryHistory undefined when the profile has none', () => {
    const normalized = normalizePayrollProfile(validProfile())
    expect(normalized?.salaryHistory).toBeUndefined()
  })
})
