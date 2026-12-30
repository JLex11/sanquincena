import { formatCOP } from '../format'
import { appendLedgerEntry } from '../ledger'
import { resolvePayrollParameters } from '../payroll/parameters'
import { applyPocketDeltas, getPocket, OPERATING_POCKET_ID } from '../pockets'
import type { FinancialState, PocketId } from '../types'
import { calculateEmployeePeriodPay, type EmployeePeriodPayBreakdown } from './calculate'
import {
  employeePeriodForDate,
  type PayrollPeriodDescriptor,
  payrollPayDatesBetween,
} from './periods'
import {
  type BusinessPayrollState,
  EMPTY_BUSINESS_PAYROLL_STATE,
  getBusinessPayrollState,
  type PayrollRunPayment,
} from './types'

export interface PayrollRunLine extends EmployeePeriodPayBreakdown {
  period: PayrollPeriodDescriptor
  isPaid: boolean
  paidPayment?: PayrollRunPayment
}

export interface PayrollRunSummary {
  periodKey: string
  payDateISO: string
  label: string
  periodFraction: number
  lines: PayrollRunLine[]
  totalNet: number
  totalPendingNet: number
  totalPaidNet: number
  pendingCount: number
  paidCount: number
  totalEmployerPila: number
  totalMonthlyProvisions: number
}

function activePaymentFor(
  payroll: BusinessPayrollState,
  employeeId: string,
  periodKey: string,
): PayrollRunPayment | undefined {
  return payroll.payments.find(
    (item) => item.employeeId === employeeId && item.periodKey === periodKey && !item.reversed,
  )
}

export function canMutatePeriodNovelties(
  state: FinancialState,
  employeeId: string,
  periodKey: string,
): boolean {
  const payroll = getBusinessPayrollState(state)
  return activePaymentFor(payroll, employeeId, periodKey) === undefined
}

export function buildPayrollRun(
  state: FinancialState,
  period: PayrollPeriodDescriptor,
  asOfISO: string,
): PayrollRunSummary {
  const payroll = getBusinessPayrollState(state)
  const year = Number.parseInt(period.payDateISO.slice(0, 4) || asOfISO.slice(0, 4), 10)
  const { parameters } = resolvePayrollParameters(year, state.payroll?.parametersOverrides)

  const lines: PayrollRunLine[] = []
  for (const employee of payroll.employees) {
    const businessIsMonthly = period.periodKey.endsWith(':M')
    const businessIsSemimonthly =
      period.periodKey.endsWith(':Q1') || period.periodKey.endsWith(':Q2')
    const matchesBusinessCycle =
      (employee.payFrequency === 'monthly' && businessIsMonthly) ||
      (employee.payFrequency === 'semimonthly' && businessIsSemimonthly)

    let employeePeriod = employeePeriodForDate(employee, period.payDateISO)
    if (!matchesBusinessCycle) {
      const monthStartISO = `${period.payDateISO.slice(0, 7)}-01`
      const candidates = payrollPayDatesBetween(employee, monthStartISO, period.payDateISO)
      const oldestUnpaid = candidates.find(
        (candidate) => activePaymentFor(payroll, employee.id, candidate.periodKey) === undefined,
      )
      if (oldestUnpaid) {
        employeePeriod = oldestUnpaid
      } else if (candidates.length > 0) {
        employeePeriod = candidates[candidates.length - 1]!
      }
    }

    const paidPayment = activePaymentFor(payroll, employee.id, employeePeriod.periodKey)
    if (!employee.active && paidPayment === undefined) continue
    const breakdown = calculateEmployeePeriodPay(
      employee,
      employeePeriod,
      payroll.novelties,
      parameters,
      payroll.settings,
    )
    lines.push({
      ...breakdown,
      period: employeePeriod,
      isPaid: paidPayment !== undefined,
      ...(paidPayment ? { paidPayment } : {}),
    })
  }

  let totalNet = 0
  let totalPendingNet = 0
  let totalPaidNet = 0
  let pendingCount = 0
  let paidCount = 0
  let totalEmployerPila = 0
  let totalMonthlyProvisions = 0

  for (const line of lines) {
    totalEmployerPila += line.employerPila.total
    totalMonthlyProvisions += line.monthlyProvisions.total
    if (line.isPaid && line.paidPayment) {
      totalPaidNet += line.paidPayment.netPaid
      totalNet += line.paidPayment.netPaid
      paidCount += 1
    } else {
      totalPendingNet += line.netPay
      totalNet += line.netPay
      pendingCount += 1
    }
  }

  return {
    periodKey: period.periodKey,
    payDateISO: period.payDateISO,
    label: period.label,
    periodFraction: period.periodFraction,
    lines,
    totalNet,
    totalPendingNet,
    totalPaidNet,
    pendingCount,
    paidCount,
    totalEmployerPila,
    totalMonthlyProvisions,
  }
}

export interface PayEmployeePayrollInput {
  employeeId: string
  period: PayrollPeriodDescriptor
  pocketId?: PocketId
  actualDateISO: string
  idGenerator: (prefix: string) => string
}

export type PayrollMutationResult =
  | { ok: true; state: FinancialState; payment?: PayrollRunPayment }
  | { ok: false; error: string }

export function payEmployeePayrollInState(
  state: FinancialState,
  input: PayEmployeePayrollInput,
): PayrollMutationResult {
  const payroll = state.businessPayroll ?? {
    ...EMPTY_BUSINESS_PAYROLL_STATE,
    settings: { ...EMPTY_BUSINESS_PAYROLL_STATE.settings },
  }
  const employee = payroll.employees.find((item) => item.id === input.employeeId && item.active)
  if (!employee) {
    return { ok: false, error: 'No se encontró la persona activa en el equipo.' }
  }
  if (activePaymentFor(payroll, employee.id, input.period.periodKey)) {
    return { ok: false, error: `${employee.name} ya tiene un pago registrado en este periodo.` }
  }
  const pocketId = input.pocketId ?? employee.pocketId ?? OPERATING_POCKET_ID
  if (!getPocket(state, pocketId)) {
    return { ok: false, error: 'La cuenta de pago seleccionada no existe.' }
  }
  const year = Number.parseInt(input.period.payDateISO.slice(0, 4), 10)
  const { parameters } = resolvePayrollParameters(year, state.payroll?.parametersOverrides)
  const breakdown = calculateEmployeePeriodPay(
    employee,
    input.period,
    payroll.novelties,
    parameters,
    payroll.settings,
  )
  const netPaid = breakdown.netPay
  const paymentId = input.idGenerator('bpay')
  const deltas = netPaid > 0 ? { [pocketId]: -netPaid } : {}

  const withBalance: FinancialState =
    netPaid > 0 ? { ...state, pockets: applyPocketDeltas(state.pockets, deltas) } : state
  const withLedger = appendLedgerEntry(withBalance, {
    kind: 'rule_payment',
    effectiveDateISO: input.actualDateISO,
    recordedDateISO: input.actualDateISO,
    title: `Nómina · ${employee.name}`,
    category: 'Nómina',
    amount: -netPaid,
    pocketDeltas: deltas,
    cashAffected: netPaid > 0,
    sourceId: `bpayroll:${employee.id}`,
    sourceRecordId: paymentId,
    occurrenceKey: `bpayroll:${employee.id}:${input.period.periodKey}`,
    employeeId: employee.id,
    payrollPeriodKey: input.period.periodKey,
  })
  const ledgerEntryId = withLedger.ledger![withLedger.ledger!.length - 1]!.id
  const payment: PayrollRunPayment = {
    id: paymentId,
    employeeId: employee.id,
    periodKey: input.period.periodKey,
    payDateISO: input.actualDateISO,
    grossAmount: breakdown.grossEarned,
    deductionsAmount: breakdown.totalDeductions,
    netPaid,
    pocketId,
    ledgerEntryId,
  }
  const nextState: FinancialState = {
    ...withLedger,
    businessPayroll: {
      ...payroll,
      payments: [...payroll.payments, payment],
    },
  }
  return { ok: true, state: nextState, payment }
}

export function payPendingPayrollBatchInState(
  state: FinancialState,
  input: {
    period: PayrollPeriodDescriptor
    actualDateISO: string
    idGenerator: (prefix: string) => string
  },
): { ok: true; state: FinancialState; paidCount: number } | { ok: false; error: string } {
  const payroll = getBusinessPayrollState(state)
  const pending = payroll.employees
    .filter((emp) => emp.active)
    .map((emp) => ({
      employee: emp,
      employeePeriod: employeePeriodForDate(emp, input.period.payDateISO),
    }))
    .filter(
      ({ employee, employeePeriod }) =>
        !activePaymentFor(payroll, employee.id, employeePeriod.periodKey),
    )
  if (pending.length === 0) {
    return { ok: false, error: 'No hay pagos pendientes en este periodo.' }
  }
  let current = state
  let paidCount = 0
  for (const { employee, employeePeriod } of pending) {
    const result = payEmployeePayrollInState(current, {
      employeeId: employee.id,
      period: employeePeriod,
      pocketId: employee.pocketId,
      actualDateISO: input.actualDateISO,
      idGenerator: input.idGenerator,
    })
    if (!result.ok) return result
    current = result.state
    paidCount += 1
  }
  return { ok: true, state: current, paidCount }
}

export function reverseEmployeePayrollInState(
  state: FinancialState,
  paymentId: string,
  actualDateISO: string,
  _idGenerator: (prefix: string) => string,
): PayrollMutationResult {
  const payroll = state.businessPayroll
  if (!payroll) return { ok: false, error: 'No hay nómina registrada.' }
  const payment = payroll.payments.find((item) => item.id === paymentId)
  if (!payment) return { ok: false, error: 'No se encontró el pago de nómina.' }
  if (payment.reversed) return { ok: false, error: 'Este pago ya fue deshecho.' }

  const employee = payroll.employees.find((item) => item.id === payment.employeeId)
  const title = `Reverso nómina · ${employee?.name ?? 'Empleado'}`
  const deltas = payment.netPaid > 0 ? { [payment.pocketId]: payment.netPaid } : {}
  const withBalance: FinancialState =
    payment.netPaid > 0 && getPocket(state, payment.pocketId)
      ? { ...state, pockets: applyPocketDeltas(state.pockets, deltas) }
      : state

  const withLedger = appendLedgerEntry(withBalance, {
    kind: 'rule_payment_reversal',
    effectiveDateISO: actualDateISO,
    recordedDateISO: actualDateISO,
    title,
    category: 'Nómina',
    amount: payment.netPaid,
    pocketDeltas: deltas,
    cashAffected: payment.netPaid > 0,
    reversesId: payment.ledgerEntryId,
    sourceId: `bpayroll:${payment.employeeId}`,
    sourceRecordId: payment.id,
    occurrenceKey: `bpayroll:${payment.employeeId}:${payment.periodKey}`,
    employeeId: payment.employeeId,
    payrollPeriodKey: payment.periodKey,
  })

  const nextState: FinancialState = {
    ...withLedger,
    businessPayroll: {
      ...payroll,
      payments: payroll.payments.map((item) =>
        item.id === paymentId ? { ...item, reversed: true } : item,
      ),
    },
  }
  return { ok: true, state: nextState, payment: { ...payment, reversed: true } }
}

export function formatPayrollReceiptText(
  line: PayrollRunLine,
  periodLabel: string,
  businessName: string,
): string {
  const parts: string[] = [
    `Comprobante de pago — ${businessName || 'Mi negocio'}`,
    `Persona: ${line.employee.name}${line.employee.role ? ` (${line.employee.role})` : ''}`,
    `Periodo: ${periodLabel}`,
    `Salario base: ${formatCOP(line.baseSalary)}`,
  ]
  if (line.transportAllowance > 0) {
    parts.push(`Auxilio de transporte: ${formatCOP(line.transportAllowance)}`)
  }
  if (line.overtimeTotal > 0) {
    parts.push(`Horas extra / recargos: +${formatCOP(line.overtimeTotal)}`)
  }
  if (line.bonusTotal > 0) {
    parts.push(`Bonos: +${formatCOP(line.bonusTotal)}`)
  }
  if (line.commissionTotal > 0) {
    parts.push(`Comisiones: +${formatCOP(line.commissionTotal)}`)
  }
  if (line.legalDeductions > 0) {
    parts.push(`Salud y pensión (empleado): -${formatCOP(line.legalDeductions)}`)
  }
  if (line.advanceTotal > 0) {
    parts.push(`Adelantos: -${formatCOP(line.advanceTotal)}`)
  }
  if (line.deductionTotal > 0) {
    parts.push(`Descuentos: -${formatCOP(line.deductionTotal)}`)
  }
  if (line.unpaidLeaveTotal > 0) {
    parts.push(`Días no laborados: -${formatCOP(line.unpaidLeaveTotal)}`)
  }
  const finalAmount = line.paidPayment ? line.paidPayment.netPaid : line.netPay
  parts.push(`Total neto pagado: ${formatCOP(finalAmount)}`)
  return parts.join('\n')
}

export interface PastPayrollRunPayment {
  payment: PayrollRunPayment
  employeeName: string
  employeeRole?: string
}

export interface PastPayrollRunGroup {
  periodKey: string
  periodLabel: string
  latestPayDateISO: string
  totalPaidNet: number
  payments: PastPayrollRunPayment[]
}

const SHORT_MONTHS_BY_NUM = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const

function formatPeriodKeyLabel(periodKey: string): string {
  const [left, suffix] = periodKey.split(':')
  if (!left || !suffix) return periodKey
  if (suffix === 'BW') return `Catorcena · ${left}`
  if (suffix === 'W') return `Semana · ${left}`
  const [year, monthStr] = left.split('-')
  const monthIdx = Number.parseInt(monthStr ?? '', 10) - 1
  const monthText = SHORT_MONTHS_BY_NUM[monthIdx]
  if (!year || !monthText) return periodKey
  if (suffix === 'Q1') return `1.ª quincena · ${monthText} ${year}`
  if (suffix === 'Q2') return `2.ª quincena · ${monthText} ${year}`
  if (suffix === 'M') return `Mes · ${monthText} ${year}`
  return periodKey
}

export function listPastPayrollRuns(state: FinancialState): PastPayrollRunGroup[] {
  const payroll = getBusinessPayrollState(state)
  const employeeById = new Map(payroll.employees.map((emp) => [emp.id, emp]))
  const groups = new Map<string, PastPayrollRunGroup>()

  for (const payment of payroll.payments) {
    if (payment.reversed) continue
    const employee = employeeById.get(payment.employeeId)
    const entry: PastPayrollRunPayment = {
      payment,
      employeeName: employee?.name ?? 'Empleado',
      ...(employee?.role ? { employeeRole: employee.role } : {}),
    }
    const existing = groups.get(payment.periodKey)
    if (existing) {
      existing.payments.push(entry)
      existing.totalPaidNet += payment.netPaid
      if (payment.payDateISO > existing.latestPayDateISO) {
        existing.latestPayDateISO = payment.payDateISO
      }
    } else {
      groups.set(payment.periodKey, {
        periodKey: payment.periodKey,
        periodLabel: formatPeriodKeyLabel(payment.periodKey),
        latestPayDateISO: payment.payDateISO,
        totalPaidNet: payment.netPaid,
        payments: [entry],
      })
    }
  }

  return Array.from(groups.values()).sort((a, b) => {
    if (a.latestPayDateISO !== b.latestPayDateISO) {
      return a.latestPayDateISO < b.latestPayDateISO ? 1 : -1
    }
    return a.periodKey < b.periodKey ? 1 : -1
  })
}

export function formatPaidPaymentReceiptText(
  payment: PayrollRunPayment,
  employeeName: string,
  businessName?: string,
  employeeRole?: string,
): string {
  const parts: string[] = [
    `Comprobante de pago — ${businessName?.trim() || 'Mi negocio'}`,
    `Persona: ${employeeName}${employeeRole ? ` (${employeeRole})` : ''}`,
    `Periodo: ${formatPeriodKeyLabel(payment.periodKey)}`,
    `Fecha de pago: ${payment.payDateISO}`,
    `Total devengado: ${formatCOP(payment.grossAmount)}`,
  ]
  if (payment.deductionsAmount > 0) {
    parts.push(`Deducciones: -${formatCOP(payment.deductionsAmount)}`)
  }
  parts.push(`Total neto pagado: ${formatCOP(payment.netPaid)}`)
  return parts.join('\n')
}
