import { clampDayOfMonth } from '../../domain/format'
import type { SimulationPatch } from '../../domain/types'

export type Scenario = 'income' | 'purchase' | 'debt' | 'custom'

export function emptyScenario(): SimulationPatch {
  return {
    enabled: true,
    extraMonthlyIncome: 0,
    extraMonthlyExpense: 0,
    oneTimeDeltaToday: 0,
    extraDebtMonthlyPayment: 0,
  }
}

export function suggestedScenario(kind: Exclude<Scenario, 'custom'>): SimulationPatch {
  const patch = emptyScenario()
  if (kind === 'income') patch.extraMonthlyIncome = 100_000
  if (kind === 'purchase') patch.oneTimeDeltaToday = -500_000
  if (kind === 'debt') patch.extraDebtMonthlyPayment = 100_000
  return patch
}

export function scenarioKind(patch: SimulationPatch): Scenario {
  if (patch.remuneratedRateOverrideEA !== undefined) return 'custom'
  const values = [
    patch.extraMonthlyIncome,
    patch.extraMonthlyExpense,
    patch.oneTimeDeltaToday,
    patch.extraDebtMonthlyPayment,
  ]
  if (values.filter((value) => value !== 0).length !== 1) return 'custom'
  if (patch.extraMonthlyIncome > 0) return 'income'
  if (patch.oneTimeDeltaToday < 0) return 'purchase'
  if (patch.extraDebtMonthlyPayment > 0) return 'debt'
  return 'custom'
}

export function hasScenarioChanges(patch: SimulationPatch): boolean {
  return (
    patch.extraMonthlyIncome !== 0 ||
    patch.extraMonthlyExpense !== 0 ||
    patch.oneTimeDeltaToday !== 0 ||
    patch.extraDebtMonthlyPayment !== 0 ||
    patch.remuneratedRateOverrideEA !== undefined
  )
}

// Matches the monthly overlay date used by projectCashFlow.
export function firstMonthlyScenarioDate(todayISO: string): string {
  let [year, month, day] = todayISO.split('-').map(Number) as [number, number, number]
  const monthlyDay = (day % 28) + 1
  if (monthlyDay < day) {
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return clampDayOfMonth(year, month, monthlyDay)
}
