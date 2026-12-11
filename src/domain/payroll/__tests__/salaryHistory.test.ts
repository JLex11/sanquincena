import { describe, expect, test } from 'bun:test'
import type { MovementRule, PayrollProfile, PayrollSalaryChange } from '../../types'
import { buildPayrollInputs, resolvePayrollSalary } from '../resolve'
import {
  removeSalaryChange,
  salaryChangeAt,
  sanitizeSalaryChanges,
  upsertSalaryChange,
} from '../salaryHistory'

function change(effectiveFromISO: string, monthlyAmount: number): PayrollSalaryChange {
  return { effectiveFromISO, monthlyAmount }
}

describe('sanitizeSalaryChanges', () => {
  test('sorts ascending by effective date and rounds amounts to whole COP', () => {
    const clean = sanitizeSalaryChanges([
      change('2026-04-01', 3_600_000.6),
      change('2026-01-01', 2_999_999.4),
    ])
    expect(clean).toEqual([change('2026-01-01', 2_999_999), change('2026-04-01', 3_600_001)])
  })

  test('keeps the last entry when two changes share the same effective date', () => {
    const clean = sanitizeSalaryChanges([
      change('2026-01-01', 3_000_000),
      change('2026-04-01', 3_400_000),
      change('2026-01-01', 3_200_000),
    ])
    expect(clean).toEqual([change('2026-01-01', 3_200_000), change('2026-04-01', 3_400_000)])
  })

  test('drops invalid dates and zero, negative or NaN amounts', () => {
    const clean = sanitizeSalaryChanges([
      change('not-a-date', 3_000_000),
      change('2026-02-31', 3_000_000),
      change('2026-01-01', 0),
      change('2026-02-01', -500_000),
      change('2026-03-01', Number.NaN),
      change('2026-04-01', 3_600_000),
    ])
    expect(clean).toEqual([change('2026-04-01', 3_600_000)])
  })
})

describe('salaryChangeAt', () => {
  const history = [change('2026-01-01', 3_000_000), change('2026-04-01', 3_600_000)]

  test('returns the new stretch exactly on the change date', () => {
    expect(salaryChangeAt(history, '2026-04-01')).toEqual(change('2026-04-01', 3_600_000))
  })

  test('returns the previous stretch the day before a change', () => {
    expect(salaryChangeAt(history, '2026-03-31')).toEqual(change('2026-01-01', 3_000_000))
  })

  test('returns undefined before the first stretch starts', () => {
    expect(salaryChangeAt(history, '2025-12-31')).toBeUndefined()
  })

  test('returns the last stretch for dates after the final change', () => {
    expect(salaryChangeAt(history, '2027-06-15')).toEqual(change('2026-04-01', 3_600_000))
  })
})

describe('upsertSalaryChange and removeSalaryChange', () => {
  test('upsert replaces the stretch that starts on the same date', () => {
    const history = [change('2026-01-01', 3_000_000), change('2026-04-01', 3_600_000)]
    expect(upsertSalaryChange(history, change('2026-04-01', 3_800_000))).toEqual([
      change('2026-01-01', 3_000_000),
      change('2026-04-01', 3_800_000),
    ])
  })

  test('upsert inserts a new stretch in date order', () => {
    const history = [change('2026-04-01', 3_600_000)]
    expect(upsertSalaryChange(history, change('2026-01-01', 3_000_000))).toEqual([
      change('2026-01-01', 3_000_000),
      change('2026-04-01', 3_600_000),
    ])
  })

  test('remove deletes the stretch starting on the given date', () => {
    const history = [change('2026-01-01', 3_000_000), change('2026-04-01', 3_600_000)]
    expect(removeSalaryChange(history, '2026-01-01')).toEqual([change('2026-04-01', 3_600_000)])
  })

  test('remove is a no-op when the date does not exist', () => {
    const history = [change('2026-01-01', 3_000_000)]
    expect(removeSalaryChange(history, '2026-09-01')).toEqual(history)
  })
})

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
    transportAllowanceMode: 'none',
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

function salaryRule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'salary-rule',
    title: 'Salario',
    kind: 'income',
    amount: 5_000_000,
    frequency: 'monthly',
    startDateISO: '2026-01-15',
    pocketId: 'operating',
    category: 'Ingresos',
    active: true,
    ...overrides,
  }
}

describe('resolvePayrollSalary with salary history', () => {
  test('uses the active history stretch even in detected mode with a different rule', () => {
    const resolvedProfile = profile({
      salaryMode: 'detected',
      salaryRuleIds: ['salary-rule'],
      manualMonthlySalary: 9_000_000,
      salaryHistory: [change('2026-01-01', 3_000_000), change('2026-04-01', 3_600_000)],
    })
    const resolution = resolvePayrollSalary({
      profile: resolvedProfile,
      rules: [salaryRule()],
      asOfISO: '2026-05-01',
    })
    expect(resolution.usingHistory).toBe(true)
    expect(resolution.monthlySalary).toBe(3_600_000)
    expect(resolution.inputAmount).toBe(3_600_000)
    expect(resolution.currentChange).toEqual(change('2026-04-01', 3_600_000))
    expect(resolution.detectedMonthly).toBe(5_000_000)
    expect(resolution.segments.map((segment) => segment.monthlySalary)).toEqual([
      3_000_000, 3_600_000,
    ])
  })

  test('buildPayrollInputs hands the history segments to the calculator', () => {
    const resolvedProfile = profile({
      salaryHistory: [change('2026-01-01', 3_000_000), change('2026-04-01', 3_600_000)],
    })
    const { inputs } = buildPayrollInputs({
      profile: resolvedProfile,
      rules: [],
      todayISO: '2026-05-01',
    })
    expect(inputs.monthlySalary).toBe(3_600_000)
    expect(
      inputs.salarySegments?.map((segment) => [segment.fromISO, segment.monthlySalary]),
    ).toEqual([
      ['2026-01-01', 3_000_000],
      ['2026-04-01', 3_600_000],
    ])
  })

  test('keeps detected salary when there is no history', () => {
    const resolvedProfile = profile({
      salaryMode: 'detected',
      salaryRuleIds: ['salary-rule'],
      manualMonthlySalary: 9_000_000,
    })
    const resolution = resolvePayrollSalary({
      profile: resolvedProfile,
      rules: [salaryRule()],
      asOfISO: '2026-05-01',
    })
    expect(resolution.usingHistory).toBe(false)
    expect(resolution.monthlySalary).toBe(5_000_000)
  })

  test('keeps manual salary when there is no history', () => {
    const resolution = resolvePayrollSalary({
      profile: profile({ manualMonthlySalary: 2_800_000 }),
      rules: [salaryRule()],
      asOfISO: '2026-05-01',
    })
    expect(resolution.usingHistory).toBe(false)
    expect(resolution.monthlySalary).toBe(2_800_000)
  })

  test('a future stretch does not change the current salary but appears in segments', () => {
    const resolvedProfile = profile({
      salaryHistory: [change('2026-01-01', 3_000_000), change('2027-01-01', 4_000_000)],
    })
    const resolution = resolvePayrollSalary({
      profile: resolvedProfile,
      rules: [],
      asOfISO: '2026-06-15',
    })
    expect(resolution.monthlySalary).toBe(3_000_000)
    expect(resolution.currentChange).toEqual(change('2026-01-01', 3_000_000))
    expect(resolution.segments.map((segment) => [segment.fromISO, segment.monthlySalary])).toEqual([
      ['2026-01-01', 3_000_000],
      ['2027-01-01', 4_000_000],
    ])
  })
})
