import type { PayrollParametersOverride } from '../types'
import type { PayrollLegalParameters } from './types'

const BASE_RATES = {
  healthRate: 0.04,
  pensionRate: 0.04,
  cesantiasInterestRate: 0.12,
  daysPerYear: 360,
  daysPerSemester: 180,
  primaDaysPerYear: 30,
  vacationDaysPerYear: 15,
  maxIbcSmmlv: 25,
} as const

/**
 * Reference legal values bundled with the app. They are editable per year from
 * the payroll setup because the government updates them every December.
 */
export const PAYROLL_PARAMETERS: Record<number, PayrollLegalParameters> = {
  2025: {
    year: 2025,
    smmlv: 1_423_500,
    transportAllowance: 200_000,
    uvt: 49_799,
    ...BASE_RATES,
  },
  2026: {
    year: 2026,
    smmlv: 1_750_905,
    transportAllowance: 249_095,
    uvt: 52_374,
    ...BASE_RATES,
  },
}

export const PAYROLL_PARAMETER_YEARS = Object.keys(PAYROLL_PARAMETERS)
  .map(Number)
  .sort((a, b) => a - b)

const MIN_YEAR = PAYROLL_PARAMETER_YEARS[0]!
const MAX_YEAR = PAYROLL_PARAMETER_YEARS[PAYROLL_PARAMETER_YEARS.length - 1]!

function positiveOverride(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined
}

export interface ResolvedPayrollParameters {
  parameters: PayrollLegalParameters
  /** True when the requested year has no bundled values and the nearest one was used. */
  fallback: boolean
  /** Year whose values were actually used (differs from `parameters.year` on fallback). */
  sourceYear: number
}

/**
 * Resolves the legal values for a calendar year, applying the user's overrides.
 * Years outside the bundled table use the nearest year and report a fallback so
 * the UI can ask the user to update the values.
 */
export function resolvePayrollParameters(
  year: number,
  overrides?: Record<string, PayrollParametersOverride>,
): ResolvedPayrollParameters {
  const safeYear = Number.isFinite(year) ? Math.trunc(year) : MAX_YEAR
  const exact = PAYROLL_PARAMETERS[safeYear]
  const baseYear = exact ? safeYear : safeYear > MAX_YEAR ? MAX_YEAR : MIN_YEAR
  const base = PAYROLL_PARAMETERS[baseYear]!
  const override = overrides?.[String(safeYear)]
  const smmlv = positiveOverride(override?.smmlv) ?? base.smmlv
  const transportAllowance =
    positiveOverride(override?.transportAllowance) ?? base.transportAllowance
  const uvt = positiveOverride(override?.uvt) ?? base.uvt
  return {
    parameters: {
      ...base,
      year: safeYear,
      smmlv,
      transportAllowance,
      uvt,
    },
    fallback: exact === undefined,
    sourceYear: baseYear,
  }
}

/** Fondo de Solidaridad Pensional rate (employee contribution) for an IBC. */
export function fspRateForIbc(ibc: number, smmlv: number): number {
  if (!Number.isFinite(ibc) || !Number.isFinite(smmlv) || smmlv <= 0 || ibc <= 0) return 0
  const ratio = ibc / smmlv
  if (ratio < 4) return 0
  if (ratio < 16) return 0.01
  if (ratio < 17) return 0.012
  if (ratio < 18) return 0.014
  if (ratio < 19) return 0.016
  if (ratio < 20) return 0.018
  return 0.02
}

/** Transport allowance applies only when the salary does not exceed 2 SMMLV. */
export function transportAllowanceFor(
  monthlySalary: number,
  parameters: PayrollLegalParameters,
): number {
  if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) return 0
  return monthlySalary <= parameters.smmlv * 2 ? parameters.transportAllowance : 0
}
