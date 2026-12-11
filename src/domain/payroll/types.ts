import type { PayrollParametersOverride } from '../types'

export type PayrollPayoutConcept = 'prima_junio' | 'prima_diciembre' | 'cesantias' | 'intereses'

export interface PayrollLegalParameters {
  year: number
  smmlv: number
  transportAllowance: number
  uvt: number
  healthRate: number
  pensionRate: number
  cesantiasInterestRate: number
  daysPerYear: number
  daysPerSemester: number
  primaDaysPerYear: number
  vacationDaysPerYear: number
  maxIbcSmmlv: number
}

export interface PayrollPeriod {
  year: number
  startISO: string
  endISO: string
  totalDays: number
}

export interface PayrollPayout {
  concept: PayrollPayoutConcept
  /** Stable key such as `prima-diciembre-2026` or `intereses-2026`. */
  periodKey: string
  periodLabel: string
  accrualStartISO: string
  accrualEndISO: string
  payDateISO: string
  /** Days assumed for the full period. */
  daysWorked: number
  totalDays: number
  /** Salary + variable pay + transport allowance. */
  base: number
  /** Amount expected when the full period is worked. */
  amount: number
  /** Amount accrued up to today. */
  accruedToDate: number
  affectsCash: boolean
}

export interface VacationAccrual {
  year: number
  daysWorked: number
  accruedDays: number
  takenDays: number
  carryoverDays: number
  balanceDays: number
  /** Salary only; transport allowance and variable pay are excluded. */
  amount: number
}

export interface NetSalaryBreakdown {
  gross: number
  variable: number
  transportAllowance: number
  /** Contribution base: salary + variable, capped at 25 SMMLV, without transport. */
  ibc: number
  cappedIbc: boolean
  health: number
  pension: number
  fspRate: number
  fsp: number
  withholding: number
  net: number
}

export interface FinalSettlementResult {
  endDateISO: string
  prima: PayrollPayout
  cesantias: PayrollPayout
  intereses: PayrollPayout
  vacations: VacationAccrual
  pendingSalary: number
  total: number
}

export type PayrollWarningCode =
  | 'fallback_parameters'
  | 'salary_below_minimum'
  | 'no_salary_source'
  | 'net_estimated'
  | 'transport_manual'

export interface PayrollWarning {
  code: PayrollWarningCode
  message: string
}

export interface PayrollBaseSummary {
  monthlySalary: number
  variableMonthlyPay: number
  transportAllowance: number
  prestacionesBase: number
  ibc: number
}

export interface PayrollCalculation {
  asOfISO: string
  currentYear: number
  parameters: PayrollLegalParameters
  parametersFallback: boolean
  base: PayrollBaseSummary
  current: {
    primaJunio: PayrollPayout
    primaDiciembre: PayrollPayout
    cesantias: PayrollPayout
    intereses: PayrollPayout
  }
  upcoming: PayrollPayout[]
  vacations: VacationAccrual
  netSalary: NetSalaryBreakdown
  warnings: PayrollWarning[]
}

/**
 * One dated stretch of gross monthly salary handed to the calculator. Past
 * accrual periods are prorated across the segments they overlap; the segment
 * active at `asOfISO` must match `PayrollInputs.monthlySalary`.
 */
export interface PayrollSalarySegment {
  fromISO: string
  /** Amount in the profile's input units (gross or net), as typed/detected. */
  inputAmount: number
  /** Gross monthly salary for this stretch. */
  monthlySalary: number
}

export interface PayrollInputs {
  /** Gross ordinary monthly salary, before deductions (the stretch active at asOfISO). */
  monthlySalary: number
  /**
   * Dated gross stretches. Optional for backwards compatibility: single-salary
   * callers (chat fallback, tests) omit it and get one stretch.
   */
  salarySegments?: PayrollSalarySegment[]
  /**
   * Units of `salarySegments[].inputAmount`. When 'net', each stretch is
   * grossed up with the parameters of the accrual year being calculated;
   * defaults to 'gross' for callers that only carry gross stretches.
   */
  salaryInputMode?: 'gross' | 'net'
  /** Average commissions, overtime or habitual bonuses included in the base. */
  variableMonthlyPay: number
  employmentStartISO: string
  asOfISO: string
  transportAllowanceMode: 'auto' | 'manual' | 'none'
  manualTransportAllowance?: number
  monthlyWithholding?: number
  vacationTakenDays: number
  vacationCarryoverDays: number
  /** Business days taken per year, for final settlements in another year. */
  vacationTakenByYear?: Record<string, number>
  parametersOverrides?: Record<string, PayrollParametersOverride>
}

export interface NetSalaryInput {
  monthlySalary: number
  variableMonthlyPay: number
  transportAllowance: number
  monthlyWithholding?: number
  parameters: PayrollLegalParameters
}

export interface FinalSettlementInput extends PayrollInputs {
  endDateISO: string
  pendingSalaryDays?: number
  includePendingSalary?: boolean
}
