import {
  currentPayrollPeriod,
  type PayrollPeriodDescriptor,
} from '../domain/businessPayroll/periods'
import { buildPayrollRun, type PayrollRunSummary } from '../domain/businessPayroll/run'
import {
  type BusinessPayrollSettings,
  getBusinessPayrollState,
} from '../domain/businessPayroll/types'
import type { AppPreferences } from '../domain/types'
import {
  memoizeFinancialSelector,
  useFinancialPreferences,
  useFinancialState,
  useTodayISO,
} from './financialSelectors'

export interface BusinessPayrollSummary {
  settings: BusinessPayrollSettings
  activeCount: number
  archivedCount: number
  currentPeriod: PayrollPeriodDescriptor
  run: PayrollRunSummary
}

const getBusinessPayrollSummary = memoizeFinancialSelector(
  (
    state,
    payCycleDays: AppPreferences['payCycleDays'],
    todayISO: string,
    periodOverride?: PayrollPeriodDescriptor,
  ) => {
    const payroll = getBusinessPayrollState(state)
    const currentPeriod = periodOverride ?? currentPayrollPeriod(payCycleDays, todayISO)
    const run = buildPayrollRun(state, currentPeriod, todayISO)
    const activeCount = payroll.employees.filter((emp) => emp.active).length
    const archivedCount = payroll.employees.length - activeCount
    return {
      settings: payroll.settings,
      activeCount,
      archivedCount,
      currentPeriod,
      run,
    }
  },
)

export function useOptionalBusinessPayrollSummary(
  enabled: true,
  periodOverride?: PayrollPeriodDescriptor,
): BusinessPayrollSummary
export function useOptionalBusinessPayrollSummary(
  enabled: boolean,
  periodOverride?: PayrollPeriodDescriptor,
): BusinessPayrollSummary | null
export function useOptionalBusinessPayrollSummary(
  enabled: boolean,
  periodOverride?: PayrollPeriodDescriptor,
): BusinessPayrollSummary | null {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  return enabled
    ? getBusinessPayrollSummary(state, preferences.payCycleDays, todayISO, periodOverride)
    : null
}

export function useBusinessPayrollSummary(
  periodOverride?: PayrollPeriodDescriptor,
): BusinessPayrollSummary {
  return useOptionalBusinessPayrollSummary(true, periodOverride)
}
