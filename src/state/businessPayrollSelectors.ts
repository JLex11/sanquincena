import { useMemo } from 'react'
import {
  currentPayrollPeriod,
  type PayrollPeriodDescriptor,
} from '../domain/businessPayroll/periods'
import { buildPayrollRun, type PayrollRunSummary } from '../domain/businessPayroll/run'
import {
  type BusinessPayrollSettings,
  getBusinessPayrollState,
} from '../domain/businessPayroll/types'
import { useFinancialPreferences, useFinancialState, useTodayISO } from './financialSelectors'

export interface BusinessPayrollSummary {
  settings: BusinessPayrollSettings
  activeCount: number
  archivedCount: number
  currentPeriod: PayrollPeriodDescriptor
  run: PayrollRunSummary
}

export function useBusinessPayrollSummary(
  periodOverride?: PayrollPeriodDescriptor,
): BusinessPayrollSummary {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()

  return useMemo(() => {
    const payroll = getBusinessPayrollState(state)
    const currentPeriod = periodOverride ?? currentPayrollPeriod(preferences.payCycleDays, todayISO)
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
  }, [state, preferences.payCycleDays, todayISO, periodOverride])
}
