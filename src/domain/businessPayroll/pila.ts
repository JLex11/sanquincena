import type { PayrollLegalParameters } from '../payroll/types'
import {
  ARL_RATES,
  type BusinessPayrollSettings,
  EMPLOYER_CAJA_RATE,
  EMPLOYER_HEALTH_RATE,
  EMPLOYER_ICBF_RATE,
  EMPLOYER_PENSION_RATE,
  EMPLOYER_SENA_RATE,
  type Employee,
  EXONERATION_MAX_SMMLV,
  PROVISION_CESANTIAS_RATE,
  PROVISION_INTERESES_RATE,
  PROVISION_PRIMA_RATE,
  PROVISION_VACACIONES_RATE,
} from './types'

export interface EmployerPilaBreakdown {
  pension: number
  arl: number
  caja: number
  health: number
  sena: number
  icbf: number
  total: number
  exonerated: boolean
}

export interface MonthlyProvisionBreakdown {
  prima: number
  cesantias: number
  intereses: number
  vacaciones: number
  total: number
}

const ZERO_PILA: EmployerPilaBreakdown = {
  pension: 0,
  arl: 0,
  caja: 0,
  health: 0,
  sena: 0,
  icbf: 0,
  total: 0,
  exonerated: false,
}

const ZERO_PROVISIONS: MonthlyProvisionBreakdown = {
  prima: 0,
  cesantias: 0,
  intereses: 0,
  vacaciones: 0,
  total: 0,
}

export function calculateEmployerPila(
  employee: Employee,
  monthlyIbc: number,
  params: PayrollLegalParameters,
  settings: BusinessPayrollSettings,
): EmployerPilaBreakdown {
  if (employee.contractKind !== 'labor' || !Number.isFinite(monthlyIbc) || monthlyIbc <= 0) {
    return ZERO_PILA
  }
  const cappedIbc = Math.min(monthlyIbc, params.smmlv * params.maxIbcSmmlv)
  const exonerated =
    settings.exoneratedHealthParafiscales &&
    employee.monthlySalary < params.smmlv * EXONERATION_MAX_SMMLV
  const pension = Math.round(cappedIbc * EMPLOYER_PENSION_RATE)
  const arl = Math.round(cappedIbc * (ARL_RATES[employee.arlRiskClass] ?? ARL_RATES[1]))
  const caja = Math.round(cappedIbc * EMPLOYER_CAJA_RATE)
  const health = exonerated ? 0 : Math.round(cappedIbc * EMPLOYER_HEALTH_RATE)
  const sena = exonerated ? 0 : Math.round(cappedIbc * EMPLOYER_SENA_RATE)
  const icbf = exonerated ? 0 : Math.round(cappedIbc * EMPLOYER_ICBF_RATE)
  return {
    pension,
    arl,
    caja,
    health,
    sena,
    icbf,
    total: pension + arl + caja + health + sena + icbf,
    exonerated,
  }
}

export function calculateMonthlyProvisions(
  employee: Employee,
  monthlyTransport: number,
): MonthlyProvisionBreakdown {
  if (employee.contractKind !== 'labor' || employee.monthlySalary <= 0) {
    return ZERO_PROVISIONS
  }
  const prestacionesBase = employee.monthlySalary + Math.max(0, monthlyTransport)
  const prima = Math.round(prestacionesBase * PROVISION_PRIMA_RATE)
  const cesantias = Math.round(prestacionesBase * PROVISION_CESANTIAS_RATE)
  const intereses = Math.round(prestacionesBase * PROVISION_INTERESES_RATE)
  const vacaciones = Math.round(employee.monthlySalary * PROVISION_VACACIONES_RATE)
  return {
    prima,
    cesantias,
    intereses,
    vacaciones,
    total: prima + cesantias + intereses + vacaciones,
  }
}
