import { useMemo } from 'react'
import { calculatePayroll } from '../domain/payroll/calculate'
import {
  type DetectedSalarySource,
  detectSalarySources,
  selectDetectedSalary,
  sumSalarySources,
} from '../domain/payroll/detect'
import { buildPayrollInputs, type PayrollSalaryResolution } from '../domain/payroll/resolve'
import type {
  PayrollCalculation,
  PayrollInputs,
  PayrollPayout,
  PayrollWarning,
} from '../domain/payroll/types'
import type {
  FinancialState,
  MovementRule,
  OccurrencePartialPayment,
  PayrollProfile,
  PayrollScheduledRule,
} from '../domain/types'
import { useFinancialState, useTodayISO } from './financialSelectors'

export interface PayrollPayoutStatus {
  payout: PayrollPayout
  scheduled?: PayrollScheduledRule
  rule?: MovementRule
  paid: boolean
  missingRule: boolean
  manualOverride: boolean
  dismissed: boolean
  /** Absolute COP amount already received via partial payments (0 when none). */
  receivedAmount: number
  /** Absolute programmed total; the frozen snapshot wins over rule/scheduled/calculated amounts. */
  programmedAmount: number
  /** Programmed minus received, never negative; 0 once fully paid. */
  missingAmount: number
  /** Expected date for the remaining balance; only set while partials exist. */
  missingDateISO?: string
  cesantiasAcknowledgedAt?: string
}

export interface PayrollView {
  inputs: PayrollInputs | null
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

export function buildPayrollStatuses(input: {
  profile: PayrollProfile
  payouts: PayrollPayout[]
  rules: ReadonlyArray<MovementRule>
  paidOccurrenceKeys: Record<string, boolean>
  paidOccurrencePartials?: Record<string, OccurrencePartialPayment[]>
  paidOccurrenceSnapshots?: FinancialState['paidOccurrenceSnapshots']
}): PayrollPayoutStatus[] {
  // Index once instead of find() per payout: O(P + S + R).
  const scheduledByPeriod = new Map<string, PayrollScheduledRule>()
  for (const entry of input.profile.scheduled) {
    if (!scheduledByPeriod.has(entry.periodKey)) scheduledByPeriod.set(entry.periodKey, entry)
  }
  const rulesById = new Map<string, MovementRule>()
  for (const rule of input.rules) {
    if (!rulesById.has(rule.id)) rulesById.set(rule.id, rule)
  }
  const dismissed = new Set(input.profile.dismissedPeriodKeys)

  const byPeriod = new Map<string, PayrollPayoutStatus>()
  for (const payout of input.payouts) {
    if (byPeriod.has(payout.periodKey)) continue
    const scheduled = scheduledByPeriod.get(payout.periodKey)
    const rule = scheduled ? rulesById.get(scheduled.ruleId) : undefined
    const paid =
      payout.concept === 'cesantias'
        ? input.profile.cesantiasAcknowledged[payout.periodKey] !== undefined
        : rule
          ? input.paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true
          : false
    const occurrenceKey = rule
      ? `${rule.id}:${rule.startDateISO}`
      : scheduled
        ? `${scheduled.ruleId}:${scheduled.dateISO}`
        : undefined
    const partials = occurrenceKey ? (input.paidOccurrencePartials?.[occurrenceKey] ?? []) : []
    const receivedAmount = partials.reduce((sum, item) => sum + Math.abs(item.amount), 0)
    const snapshot = occurrenceKey ? input.paidOccurrenceSnapshots?.[occurrenceKey] : undefined
    const programmedAmount =
      snapshot?.expectedAmount !== undefined
        ? Math.abs(snapshot.expectedAmount)
        : paid && snapshot
          ? Math.abs(snapshot.amount)
          : (scheduled?.amount ?? rule?.amount ?? payout.amount)
    const missingAmount = paid ? 0 : Math.max(0, programmedAmount - receivedAmount)
    const missingDateISO =
      partials.length > 0 && !paid
        ? (snapshot?.remainingExpectedDateISO ?? scheduled?.dateISO ?? payout.payDateISO)
        : undefined
    byPeriod.set(payout.periodKey, {
      payout,
      ...(scheduled ? { scheduled } : {}),
      ...(rule ? { rule } : {}),
      paid,
      receivedAmount,
      programmedAmount,
      missingAmount,
      ...(missingDateISO !== undefined ? { missingDateISO } : {}),
      missingRule: scheduled !== undefined && rule === undefined,
      manualOverride: scheduled?.manualOverride === true,
      dismissed: dismissed.has(payout.periodKey),
      ...(payout.concept === 'cesantias' &&
      input.profile.cesantiasAcknowledged[payout.periodKey] !== undefined
        ? { cesantiasAcknowledgedAt: input.profile.cesantiasAcknowledged[payout.periodKey] }
        : {}),
    })
  }
  return [...byPeriod.values()]
}

interface PayrollBaseView {
  inputs: PayrollInputs | null
  profile: PayrollProfile | undefined
  resolution: PayrollSalaryResolution | null
  calculation: PayrollCalculation | null
  detectedSources: DetectedSalarySource[]
  detectedMonthly: number
  selectedSources: DetectedSalarySource[]
  payouts: PayrollPayout[]
  isConfigured: boolean
  hasDetectedSalary: boolean
  warnings: PayrollWarning[]
}

const EMPTY_STATUSES: PayrollPayoutStatus[] = []

export function usePayrollView(): PayrollView {
  const state = useFinancialState()
  const todayISO = useTodayISO()

  // Base calculation: depends only on the profile, the rules and the day.
  // Paying any occurrence (paidOccurrenceKeys change) must not re-run the
  // prestaciones math; only the cheap status derivation below re-runs.
  const base = useMemo<PayrollBaseView>(() => {
    const profile = state.payroll
    const detectedSources = detectSalarySources(state.rules)
    const defaultDetected = selectDetectedSalary(detectedSources)
    const detectedMonthly = sumSalarySources(defaultDetected)
    if (!profile) {
      return {
        profile: undefined,
        inputs: null,
        resolution: null,
        calculation: null,
        detectedSources,
        detectedMonthly,
        selectedSources: defaultDetected,
        payouts: [],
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
    const payouts = [
      calculation.current.primaJunio,
      calculation.current.primaDiciembre,
      calculation.current.cesantias,
      calculation.current.intereses,
      ...calculation.upcoming,
    ]
    return {
      profile,
      inputs,
      resolution,
      calculation,
      detectedSources,
      detectedMonthly,
      selectedSources,
      payouts,
      isConfigured: true,
      hasDetectedSalary: detectedMonthly > 0,
      warnings: [...resolution.warnings, ...calculation.warnings],
    }
  }, [state.payroll, state.rules, todayISO])

  const paidOccurrenceKeys = state.paidOccurrenceKeys
  const paidOccurrencePartials = state.paidOccurrencePartials
  const paidOccurrenceSnapshots = state.paidOccurrenceSnapshots
  const statuses = useMemo<PayrollPayoutStatus[]>(() => {
    if (base.profile === undefined) return EMPTY_STATUSES
    return buildPayrollStatuses({
      profile: base.profile,
      payouts: base.payouts,
      rules: state.rules,
      paidOccurrenceKeys,
      paidOccurrencePartials,
      paidOccurrenceSnapshots,
    })
  }, [base, paidOccurrenceKeys, paidOccurrencePartials, paidOccurrenceSnapshots, state.rules])

  return useMemo<PayrollView>(
    () => ({
      profile: base.profile,
      inputs: base.inputs,
      resolution: base.resolution,
      calculation: base.calculation,
      detectedSources: base.detectedSources,
      detectedMonthly: base.detectedMonthly,
      selectedSources: base.selectedSources,
      statuses,
      isConfigured: base.isConfigured,
      hasDetectedSalary: base.hasDetectedSalary,
      warnings: base.warnings,
    }),
    [base, statuses],
  )
}
