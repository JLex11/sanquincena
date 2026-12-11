import type { MovementRule, PayrollProfile, PayrollSalaryChange } from '../types'
import { estimateGrossFromNet } from './calculate'
import {
  type DetectedSalarySource,
  detectSalarySources,
  salaryFromRuleIds,
  salaryStartDate,
  selectDetectedSalary,
} from './detect'
import { resolvePayrollParameters } from './parameters'
import { salaryChangeAt, sanitizeSalaryChanges } from './salaryHistory'
import type { PayrollInputs, PayrollSalarySegment, PayrollWarning } from './types'

export interface PayrollSalaryResolution {
  /** Gross monthly salary used by every calculation (the stretch active at asOfISO). */
  monthlySalary: number
  /** The value typed or detected, in `inputMode` units (the active stretch). */
  inputAmount: number
  inputMode: 'gross' | 'net'
  /** Monthly sum of the detected income rules. */
  detectedMonthly: number
  sources: DetectedSalarySource[]
  selectedRuleIds: string[]
  startDateISO: string
  startSource: 'salary' | 'manual'
  usingDetected: boolean
  /** Sanitized dated stretches from the profile (empty when none registered). */
  historyEntries: PayrollSalaryChange[]
  /** Stretch in force at asOfISO when a history exists. */
  currentChange?: PayrollSalaryChange
  /** Gross stretches handed to the calculator for prorated accruals. */
  segments: PayrollSalarySegment[]
  usingHistory: boolean
  warnings: PayrollWarning[]
}

/** Grosses up one typed amount with the legal parameters of `year` (net mode only). */
function grossForYear(inputAmount: number, year: number, profile: PayrollProfile): number {
  if (profile.salaryInputMode !== 'net') return Math.max(0, Math.round(inputAmount))
  const parameters = resolvePayrollParameters(year, profile.parametersOverrides).parameters
  return estimateGrossFromNet({
    netAmount: inputAmount,
    variableMonthlyPay: profile.variableMonthlyPay,
    monthlyWithholding: profile.monthlyWithholding,
    parameters,
    transportAllowanceMode: profile.transportAllowanceMode,
    manualTransportAllowance: profile.manualTransportAllowance,
  })
}

export function resolvePayrollSalary(input: {
  profile: PayrollProfile
  rules: ReadonlyArray<MovementRule>
  asOfISO: string
}): PayrollSalaryResolution {
  const { profile, rules } = input
  const sources = detectSalarySources(rules)
  const selectedIds =
    profile.salaryMode === 'detected' && profile.salaryRuleIds.length > 0
      ? profile.salaryRuleIds
      : profile.salaryMode === 'detected'
        ? selectDetectedSalary(sources).map((source) => source.ruleId)
        : profile.salaryRuleIds
  const detectedMonthly = salaryFromRuleIds(rules, selectedIds)
  const asOfYear = Number(input.asOfISO.slice(0, 4))
  const warnings: PayrollWarning[] = []

  const detectedStart = salaryStartDate(rules, selectedIds)
  const startDateISO =
    profile.employmentStartSource === 'salary' && detectedStart
      ? detectedStart
      : profile.employmentStartISO

  const historyEntries = sanitizeSalaryChanges(profile.salaryHistory ?? [])
  const usingHistory = historyEntries.length > 0

  let inputAmount = 0
  let monthlySalary = 0
  let segments: PayrollSalarySegment[] = []
  let currentChange: PayrollSalaryChange | undefined

  if (usingHistory) {
    // The dated history is the source of truth: rules only feed the
    // detectedMonthly suggestion shown by the UI.
    currentChange = salaryChangeAt(historyEntries, input.asOfISO) ?? historyEntries[0]
    segments = historyEntries.map((entry) => {
      const isActive = entry.effectiveFromISO === currentChange?.effectiveFromISO
      const year = isActive ? asOfYear : Number(entry.effectiveFromISO.slice(0, 4))
      return {
        fromISO: entry.effectiveFromISO,
        inputAmount: entry.monthlyAmount,
        monthlySalary: grossForYear(entry.monthlyAmount, year, profile),
      }
    })
    const activeSegment =
      segments.find((segment) => segment.fromISO === currentChange?.effectiveFromISO) ?? segments[0]
    inputAmount = activeSegment?.inputAmount ?? 0
    monthlySalary = activeSegment?.monthlySalary ?? 0
    if (profile.salaryInputMode === 'net' && inputAmount > 0) {
      warnings.push({
        code: 'net_estimated',
        message: 'El salario bruto se estimó a partir del valor neto que recibes.',
      })
    }
  } else {
    if (profile.salaryMode === 'detected') {
      inputAmount = detectedMonthly
      if (inputAmount <= 0) {
        inputAmount = profile.manualMonthlySalary ?? 0
        warnings.push({
          code: 'no_salary_source',
          message:
            'No encontramos una regla de salario. Escribe el salario mensual o crea una regla de Salario en Movimientos.',
        })
      }
    } else {
      inputAmount = profile.manualMonthlySalary ?? 0
    }
    monthlySalary = grossForYear(inputAmount, asOfYear, profile)
    if (profile.salaryInputMode === 'net' && inputAmount > 0) {
      warnings.push({
        code: 'net_estimated',
        message: 'El salario bruto se estimó a partir del valor neto que recibes.',
      })
    }
    if (inputAmount > 0) {
      segments = [{ fromISO: startDateISO, inputAmount, monthlySalary }]
    }
  }

  return {
    monthlySalary: Math.max(0, Math.round(monthlySalary)),
    inputAmount: Math.max(0, Math.round(inputAmount)),
    inputMode: profile.salaryInputMode,
    detectedMonthly,
    sources,
    selectedRuleIds: selectedIds,
    startDateISO,
    startSource: profile.employmentStartSource,
    usingDetected: profile.salaryMode === 'detected',
    historyEntries,
    currentChange,
    segments,
    usingHistory,
    warnings,
  }
}

export function buildPayrollInputs(input: {
  profile: PayrollProfile
  rules: ReadonlyArray<MovementRule>
  todayISO: string
}): { inputs: PayrollInputs; resolution: PayrollSalaryResolution } {
  const resolution = resolvePayrollSalary({
    profile: input.profile,
    rules: input.rules,
    asOfISO: input.todayISO,
  })
  const year = input.todayISO.slice(0, 4)
  const inputs: PayrollInputs = {
    monthlySalary: resolution.monthlySalary,
    salarySegments: resolution.segments,
    salaryInputMode: input.profile.salaryInputMode,
    variableMonthlyPay: input.profile.variableMonthlyPay,
    employmentStartISO: resolution.startDateISO,
    asOfISO: input.todayISO,
    transportAllowanceMode: input.profile.transportAllowanceMode,
    manualTransportAllowance: input.profile.manualTransportAllowance,
    monthlyWithholding: input.profile.monthlyWithholding,
    vacationTakenDays: input.profile.vacationTakenByYear[year] ?? 0,
    vacationCarryoverDays: input.profile.vacationCarryoverDays,
    vacationTakenByYear: input.profile.vacationTakenByYear,
    parametersOverrides: input.profile.parametersOverrides,
  }
  return { inputs, resolution }
}
