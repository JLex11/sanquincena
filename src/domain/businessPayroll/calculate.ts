import { fspRateForIbc, transportAllowanceFor } from '../payroll/parameters'
import type { PayrollLegalParameters } from '../payroll/types'
import type { PayrollPeriodDescriptor } from './periods'
import {
  calculateEmployerPila,
  calculateMonthlyProvisions,
  type EmployerPilaBreakdown,
  type MonthlyProvisionBreakdown,
} from './pila'
import type { BusinessPayrollSettings, Employee, PayrollNovelty } from './types'

export interface EmployeePeriodPayBreakdown {
  employee: Employee
  periodKey: string
  periodFraction: number
  baseSalary: number
  transportAllowance: number
  monthlyTransportAllowance: number
  additions: number
  overtimeTotal: number
  bonusTotal: number
  commissionTotal: number
  grossEarned: number
  healthEmployee: number
  pensionEmployee: number
  fspEmployee: number
  legalDeductions: number
  advanceTotal: number
  deductionTotal: number
  unpaidLeaveTotal: number
  otherDeductions: number
  totalDeductions: number
  netPay: number
  employerPila: EmployerPilaBreakdown
  monthlyProvisions: MonthlyProvisionBreakdown
  novelties: PayrollNovelty[]
}

export function resolveEmployeeMonthlyTransport(
  employee: Employee,
  params: PayrollLegalParameters,
): number {
  if (employee.contractKind !== 'labor') return 0
  if (employee.transportAllowanceMode === 'none') return 0
  if (employee.transportAllowanceMode === 'manual') {
    return Math.max(0, Math.round(employee.manualTransportAllowance ?? 0))
  }
  return transportAllowanceFor(employee.monthlySalary, params)
}

export function calculateEmployeePeriodPay(
  employee: Employee,
  period: Pick<PayrollPeriodDescriptor, 'periodKey' | 'periodFraction'>,
  novelties: readonly PayrollNovelty[],
  params: PayrollLegalParameters,
  settings: BusinessPayrollSettings,
): EmployeePeriodPayBreakdown {
  const periodNovelties = novelties.filter(
    (item) => item.employeeId === employee.id && item.periodKey === period.periodKey,
  )
  const fraction =
    Number.isFinite(period.periodFraction) && period.periodFraction > 0 ? period.periodFraction : 1
  const baseSalary = Math.round(employee.monthlySalary * fraction)
  const monthlyTransport = resolveEmployeeMonthlyTransport(employee, params)
  const transportAllowance = Math.round(monthlyTransport * fraction)

  let overtimeTotal = 0
  let bonusTotal = 0
  let commissionTotal = 0
  let advanceTotal = 0
  let deductionTotal = 0
  let unpaidLeaveTotal = 0

  for (const item of periodNovelties) {
    const amount = Math.max(0, Math.round(item.amount))
    switch (item.kind) {
      case 'overtime':
        overtimeTotal += amount
        break
      case 'bonus':
        bonusTotal += amount
        break
      case 'commission':
        commissionTotal += amount
        break
      case 'advance':
        advanceTotal += amount
        break
      case 'deduction':
        deductionTotal += amount
        break
      case 'unpaid_leave':
        unpaidLeaveTotal += amount
        break
    }
  }

  const additions = overtimeTotal + bonusTotal + commissionTotal
  const grossEarned = baseSalary + transportAllowance + additions

  let healthEmployee = 0
  let pensionEmployee = 0
  let fspEmployee = 0
  let monthlyIbc = 0

  if (employee.contractKind === 'labor') {
    const periodVariableIbc = overtimeTotal + commissionTotal
    const periodRawIbc = Math.max(0, baseSalary - unpaidLeaveTotal) + periodVariableIbc
    const periodMaxIbc = Math.round(params.smmlv * params.maxIbcSmmlv * fraction)
    const periodIbc = Math.min(periodRawIbc, periodMaxIbc)
    healthEmployee = Math.round(periodIbc * params.healthRate)
    pensionEmployee = Math.round(periodIbc * params.pensionRate)
    monthlyIbc = Math.min(
      employee.monthlySalary + Math.round(periodVariableIbc / fraction),
      params.smmlv * params.maxIbcSmmlv,
    )
    const fspRate = fspRateForIbc(monthlyIbc, params.smmlv)
    fspEmployee = fspRate > 0 ? Math.round(periodIbc * fspRate) : 0
  }

  const legalDeductions = healthEmployee + pensionEmployee + fspEmployee
  const otherDeductions = advanceTotal + deductionTotal + unpaidLeaveTotal
  const totalDeductions = legalDeductions + otherDeductions
  const netPay = Math.max(0, grossEarned - totalDeductions)

  const employerPila = calculateEmployerPila(employee, monthlyIbc, params, settings)
  const monthlyProvisions = calculateMonthlyProvisions(employee, monthlyTransport)

  return {
    employee,
    periodKey: period.periodKey,
    periodFraction: fraction,
    baseSalary,
    transportAllowance,
    monthlyTransportAllowance: monthlyTransport,
    additions,
    overtimeTotal,
    bonusTotal,
    commissionTotal,
    grossEarned,
    healthEmployee,
    pensionEmployee,
    fspEmployee,
    legalDeductions,
    advanceTotal,
    deductionTotal,
    unpaidLeaveTotal,
    otherDeductions,
    totalDeductions,
    netPay,
    employerPila,
    monthlyProvisions,
    novelties: periodNovelties,
  }
}
