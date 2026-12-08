import { useMemo } from 'react'
import { calculatePayroll } from '../domain/payroll/calculate'
import {
  type DetectedSalarySource,
  detectSalarySources,
  selectDetectedSalary,
  sumSalarySources,
} from '../domain/payroll/detect'
import { buildPayrollInputs, type PayrollSalaryResolution } from '../domain/payroll/resolve'
import type { PayrollCalculation, PayrollPayout, PayrollWarning } from '../domain/payroll/types'
import type { MovementRule, PayrollProfile, PayrollScheduledRule } from '../domain/types'
import { useFinancialState, useTodayISO } from './financialSelectors'

export interface PayrollPayoutStatus {
  payout: PayrollPayout
  scheduled?: PayrollScheduledRule
  rule?: MovementRule
  paid: boolean
  missingRule: boolean
  manualOverride: boolean
  dismissed: boolean
  cesantiasAcknowledgedAt?: string
}

export interface PayrollView {
  profile: PayrollProfile | undefined
  resolution: PayrollSalaryResolution | null
  calculation: PayrollCalculation | null
  detectedSources: DetectedSalarySource[]
  detectedMonthly: number
  selectedSources: DetectedSalarySource[]
  statuses: PayrollPayoutStatus[]
  isConfigured: boolean
  hasDetectedSalary: boolean
  warnings: PayrollWarning[]
}

function buildStatuses(input: {
  profile: PayrollProfile
  payouts: PayrollPayout[]
  rules: ReadonlyArray<MovementRule>
  paidOccurrenceKeys: Record<string, boolean>
}): PayrollPayoutStatus[] {
  const byPeriod = new Map<string, PayrollPayoutStatus>()
  for (const payout of input.payouts) {
    if (byPeriod.has(payout.periodKey)) continue
    const scheduled = input.profile.scheduled.find((entry) => entry.periodKey === payout.periodKey)
    const rule = scheduled ? input.rules.find((item) => item.id === scheduled.ruleId) : undefined
    const paid =
      payout.concept === 'cesantias'
        ? input.profile.cesantiasAcknowledged[payout.periodKey] !== undefined
        : rule
          ? input.paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true
          : false
    byPeriod.set(payout.periodKey, {
      payout,
      ...(scheduled ? { scheduled } : {}),
      ...(rule ? { rule } : {}),
      paid,
      missingRule: scheduled !== undefined && rule === undefined,
      manualOverride: scheduled?.manualOverride === true,
      dismissed: input.profile.dismissedPeriodKeys.includes(payout.periodKey),
      ...(payout.concept === 'cesantias' &&
      input.profile.cesantiasAcknowledged[payout.periodKey] !== undefined
        ? { cesantiasAcknowledgedAt: input.profile.cesantiasAcknowledged[payout.periodKey] }
        : {}),
    })
  }
  return [...byPeriod.values()]
}

export function usePayrollView(): PayrollView {
  const state = useFinancialState()
  const todayISO = useTodayISO()

  return useMemo(() => {
    const profile = state.payroll
    const detectedSources = detectSalarySources(state.rules)
    const defaultDetected = selectDetectedSalary(detectedSources)
    const detectedMonthly = sumSalarySources(defaultDetected)
    if (!profile) {
      return {
        profile: undefined,
        resolution: null,
        calculation: null,
        detectedSources,
        detectedMonthly,
        selectedSources: defaultDetected,
        statuses: [],
        isConfigured: false,
        hasDetectedSalary: detectedMonthly > 0,
        warnings: [],
      }
    }

    const { inputs, resolution } = buildPayrollInputs({
      profile,
      rules: state.rules,
      todayISO,
    })
    const calculation = calculatePayroll(inputs)
    const selected = new Set(resolution.selectedRuleIds)
    const selectedSources = resolution.sources.filter((source) => selected.has(source.ruleId))
    const currentPayouts = [
      calculation.current.primaJunio,
      calculation.current.primaDiciembre,
      calculation.current.cesantias,
      calculation.current.intereses,
    ]
    const statuses = buildStatuses({
      profile,
      payouts: [...currentPayouts, ...calculation.upcoming],
      rules: state.rules,
      paidOccurrenceKeys: state.paidOccurrenceKeys,
    })
    const warnings = [...resolution.warnings, ...calculation.warnings]
    return {
      profile,
      resolution,
      calculation,
      detectedSources,
      detectedMonthly,
      selectedSources,
      statuses,
      isConfigured: true,
      hasDetectedSalary: detectedMonthly > 0,
      warnings,
    }
  }, [state.payroll, state.rules, state.paidOccurrenceKeys, todayISO])
}
