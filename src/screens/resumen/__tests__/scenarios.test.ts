import { describe, expect, test } from 'bun:test'
import { createEmptyFinancialState } from '../../../domain/backup'
import { projectCashFlow } from '../../../domain/projection'
import {
  emptyScenario,
  firstMonthlyScenarioDate,
  hasScenarioChanges,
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
})
