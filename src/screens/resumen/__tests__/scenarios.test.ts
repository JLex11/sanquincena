import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState, createSampleFinancialState } from '../../../domain/backup'
import { projectCashFlow } from '../../../domain/projection'
import {
  describeScenario,
  emptyScenario,
  firstMonthlyScenarioDate,
  hasScenarioChanges,
  monthlyRecurringTotals,
  scenarioKind,
  suggestedScenario,
} from '../scenarios'

describe('escenarios', () => {
  test('suggestions contain one change and can be identified for editing', () => {
    for (const kind of ['income', 'purchase', 'debt'] as const) {
      const patch = suggestedScenario(kind)
      expect(scenarioKind(patch)).toBe(kind)
      expect(hasScenarioChanges(patch)).toBe(true)
    }
    expect(hasScenarioChanges(emptyScenario())).toBe(false)
    expect(scenarioKind({ ...suggestedScenario('debt'), extraDebtOneTimePayment: 50000 })).toBe(
      'debt',
    )
    expect(scenarioKind({ ...suggestedScenario('income'), extraMonthlyExpense: 1 })).toBe('custom')
    expect(scenarioKind({ ...suggestedScenario('income'), remuneratedRateOverrideEA: 0 })).toBe(
      'custom',
    )
  })

  test('the date shown for monthly changes matches the projection across month and year boundaries', () => {
    for (const today of ['2026-01-01', '2026-01-27', '2026-01-28', '2026-12-31', '2028-02-29']) {
      const state = createEmptyFinancialState(today)
      const result = projectCashFlow(state, {
        startDateISO: today,
        horizonDays: 40,
        simulation: suggestedScenario('income'),
      })
      const firstChange = result.points.find((point) => point.total > 0)
      expect(firstChange?.dateISO).toBe(firstMonthlyScenarioDate(today))
    }
  })

  test('monthly totals normalise every recurring frequency', () => {
    const state = createSampleFinancialState('2026-12-07')
    const totals = monthlyRecurringTotals(state)
    // Two monthly salaries + the semiannual bonus spread over six months.
    expect(totals.income).toBe(4_983_333)
    expect(totals.expenses).toBe(2_780_000)
    expect(totals.debt).toBe(450_000)
  })

  test('presets use the real income and start on the requested date', () => {
    const state = createSampleFinancialState('2026-12-07')
    const patch = suggestedScenario('income', { state, todayISO: '2026-12-07' })
    expect(patch.extraMonthlyIncome).toBe(500_000)
    expect(patch.extraMonthlyStartISO).toBe('2026-12-07')
  })

  test('identifies advanced scenarios for editing', () => {
    expect(
      scenarioKind({
        ...emptyScenario(),
        newDebt: {
          name: 'Moto',
          principal: 2_000_000,
          annualRateEA: 0.24,
          termMonths: 12,
          startDateISO: '2026-12-07',
        },
      }),
    ).toBe('financing')
    expect(scenarioKind({ ...emptyScenario(), ruleAdjustments: { rent: { active: false } } })).toBe(
      'adjust-rule',
    )
    expect(
      scenarioKind({
        ...emptyScenario(),
        incomeDelay: { ruleId: 'salary', originalDateISO: '2026-12-15', delayDays: 15 },
      }),
    ).toBe('income-delay')
    expect(scenarioKind({ ...emptyScenario(), extraMonthlyExpense: 50_000 })).toBe('expense')
  })

  test('describes every new scenario field in plain Spanish', () => {
    const state = createSampleFinancialState('2026-12-07')
    const parts = describeScenario(
      {
        ...emptyScenario(),
        oneTimeDeltaToday: -500_000,
        oneTimeDeltaDateISO: '2027-01-20',
        extraMonthlyIncome: 100_000,
        extraMonthlyStartISO: '2026-12-07',
        extraMonthlyExpense: 50_000,
        extraDebtMonthlyPayment: 100_000,
        extraDebtTargetId: 'sample-debt-1',
        extraDebtOneTimePayment: 200_000,
        newDebt: {
          name: 'Moto',
          principal: 2_000_000,
          annualRateEA: 0.24,
          termMonths: 12,
          startDateISO: '2026-12-07',
        },
        ruleAdjustments: { 'sample-arriendo': { active: false } },
        incomeDelay: { ruleId: 'sample-sal-1', originalDateISO: '2026-12-15', delayDays: 15 },
        remuneratedRateOverrideEA: 0.08,
      },
      { state, todayISO: '2026-12-07' },
    )
    const text = parts.join(' · ')
    expect(text).toContain('20 Ene')
    expect(text).toContain('ingreso')
    expect(text).toContain('gasto')
    expect(text).toContain('Tarjeta de crédito')
    expect(text).toContain('financiar')
    expect(text).toContain('cancelar')
    expect(text).toContain('retrasar')
    expect(text).toContain('8.0% E.A.')
  })
})
