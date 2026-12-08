import type { MovementRule, PayrollProfile } from '../types'
import { estimateGrossFromNet } from './calculate'
import {
  type DetectedSalarySource,
  detectSalarySources,
  salaryFromRuleIds,
  salaryStartDate,
  selectDetectedSalary,
} from './detect'
import { resolvePayrollParameters } from './parameters'
import type { PayrollInputs, PayrollWarning } from './types'

export interface PayrollSalaryResolution {
  /** Gross monthly salary used by every calculation. */
  monthlySalary: number
  /** The value typed or detected, in `inputMode` units. */
  inputAmount: number
  inputMode: 'gross' | 'net'
  /** Monthly sum of the detected income rules. */
  detectedMonthly: number
  sources: DetectedSalarySource[]
  selectedRuleIds: string[]
  startDateISO: string
  startSource: 'salary' | 'manual'
  usingDetected: boolean
  warnings: PayrollWarning[]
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
  const year = Number(input.asOfISO.slice(0, 4))
  const parameters = resolvePayrollParameters(year, profile.parametersOverrides).parameters
  const warnings: PayrollWarning[] = []

  let inputAmount = 0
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

  let monthlySalary = inputAmount
  if (profile.salaryInputMode === 'net') {
    monthlySalary = estimateGrossFromNet({
      netAmount: inputAmount,
      variableMonthlyPay: profile.variableMonthlyPay,
      monthlyWithholding: profile.monthlyWithholding,
      parameters,
      transportAllowanceMode: profile.transportAllowanceMode,
      manualTransportAllowance: profile.manualTransportAllowance,
    })
    if (inputAmount > 0) {
      warnings.push({
        code: 'net_estimated',
        message: 'El salario bruto se estimó a partir del valor neto que recibes.',
      })
    }
  }

  const detectedStart = salaryStartDate(rules, selectedIds)
  const startDateISO =
    profile.employmentStartSource === 'salary' && detectedStart
      ? detectedStart
      : profile.employmentStartISO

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
