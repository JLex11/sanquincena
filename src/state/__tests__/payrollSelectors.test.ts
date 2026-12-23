import { describe, expect, test } from 'bun:test'
import type { PayrollPayout } from '../../domain/payroll/types'
import type { MovementRule, PayrollProfile } from '../../domain/types'
import { buildPayrollStatuses } from '../payrollSelectors'

function baseProfile(overrides: Partial<PayrollProfile> = {}): PayrollProfile {
  return {
    version: 1,
    enabled: true,
    salaryMode: 'manual',
    salaryRuleIds: [],
    manualMonthlySalary: 3_000_000,
    salaryInputMode: 'gross',
    employmentStartISO: '2025-01-01',
    employmentStartSource: 'manual',
    variableMonthlyPay: 0,
    transportAllowanceMode: 'none',
    vacationTakenByYear: {},
    vacationCarryoverDays: 0,
    parametersOverrides: {},
    cesantiasAcknowledged: {},
    dismissedPeriodKeys: [],
    schedule: { prima: true, intereses: true, cesantiasReminder: true, pocketId: 'operating' },
    scheduled: [],
    createdAtISO: '2025-01-01',
    updatedAtISO: '2026-01-01',
    ...overrides,
  }
}

function payout(overrides: Partial<PayrollPayout> = {}): PayrollPayout {
  return {
    concept: 'prima_junio',
    periodKey: 'prima_junio:2026',
    periodLabel: 'Prima junio',
    accrualStartISO: '2026-01-01',
    accrualEndISO: '2026-06-30',
    payDateISO: '2026-06-30',
    daysWorked: 180,
    totalDays: 180,
    base: 3_000_000,
    amount: 1_500_000,
    accruedToDate: 1_500_000,
    affectsCash: true,
    ...overrides,
  }
}

function rule(overrides: Partial<MovementRule> = {}): MovementRule {
  return {
    id: 'r-prima',
    title: 'Prima junio',
    kind: 'income',
    category: 'Prestaciones',
    amount: 1_500_000,
    pocketId: 'operating',
    frequency: 'once',
    startDateISO: '2026-06-30',
    active: true,
    ...overrides,
  }
}

describe('payrollSelectors.buildPayrollStatuses', () => {
  test('marks paid, missingRule, manualOverride, and dismissed correctly', () => {
    const profile = baseProfile({
      cesantiasAcknowledged: { 'cesantias:2025': '2026-02-14' },
      dismissedPeriodKeys: ['prima_diciembre:2026'],
      scheduled: [
        {
          periodKey: 'prima_junio:2026',
          concept: 'prima_junio',
          ruleId: 'r-prima',
          amount: 1_600_000,
          syncedAmount: 1_500_000,
          dateISO: '2026-06-30',
          manualOverride: true,
        },
        {
          periodKey: 'intereses:2026',
          concept: 'intereses',
          ruleId: 'r-deleted',
          amount: 180_000,
          syncedAmount: 180_000,
          dateISO: '2026-01-31',
        },
      ],
    })

    const statuses = buildPayrollStatuses({
      profile,
      payouts: [
        payout(),
        payout({
          concept: 'prima_diciembre',
          periodKey: 'prima_diciembre:2026',
          payDateISO: '2026-12-20',
        }),
        payout({ concept: 'cesantias', periodKey: 'cesantias:2025', payDateISO: '2026-02-14' }),
        payout({
          concept: 'intereses',
          periodKey: 'intereses:2026',
          payDateISO: '2026-01-31',
          amount: 180_000,
        }),
      ],
      rules: [rule()],
      paidOccurrenceKeys: { 'r-prima:2026-06-30': true },
    })

    const byKey = new Map(statuses.map((s) => [s.payout.periodKey, s]))
    expect(byKey.get('prima_junio:2026')).toMatchObject({
      paid: true,
      manualOverride: true,
      missingRule: false,
      programmedAmount: 1_600_000,
      missingAmount: 0,
    })
    expect(byKey.get('prima_diciembre:2026')).toMatchObject({
      paid: false,
      dismissed: true,
    })
    expect(byKey.get('cesantias:2025')).toMatchObject({
      paid: true,
      cesantiasAcknowledgedAt: '2026-02-14',
    })
    expect(byKey.get('intereses:2026')).toMatchObject({
      paid: false,
      missingRule: true,
    })
  })

  test('computes receivedAmount, missingAmount, and missingDateISO for partial payments', () => {
    const profile = baseProfile({
      scheduled: [
        {
          periodKey: 'prima_junio:2026',
          concept: 'prima_junio',
          ruleId: 'r-prima',
          amount: 1_500_000,
          syncedAmount: 1_500_000,
          dateISO: '2026-06-30',
        },
      ],
    })

    const [status] = buildPayrollStatuses({
      profile,
      payouts: [payout()],
      rules: [rule()],
      paidOccurrenceKeys: {},
      paidOccurrencePartials: {
        'r-prima:2026-06-30': [
          {
            id: 'p1',
            amount: 500_000,
            pocketId: 'operating',
            dateISO: '2026-06-20',
            cashAffected: true,
          },
          {
            id: 'p2',
            amount: 250_000,
            pocketId: 'operating',
            dateISO: '2026-06-25',
            cashAffected: true,
          },
        ],
      },
      paidOccurrenceSnapshots: {
        'r-prima:2026-06-30': {
          title: 'Prima junio',
          category: 'Prestaciones',
          kind: 'income',
          amount: 750_000,
          expectedAmount: 1_400_000,
          remainingExpectedDateISO: '2026-07-05',
          pocketId: 'operating',
          scheduledDateISO: '2026-06-30',
        },
      },
    })

    expect(status).toMatchObject({
      paid: false,
      receivedAmount: 750_000,
      programmedAmount: 1_400_000,
      missingAmount: 650_000,
      missingDateISO: '2026-07-05',
    })
  })
})
