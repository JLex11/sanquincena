import type { HourKind } from '../overtime'
import type { PocketId } from '../types'

export type EmployeeContractKind = 'labor' | 'contractor'
export type EmployeePayFrequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly'
export type ArlRiskClass = 1 | 2 | 3 | 4 | 5

export const ARL_RATES: Record<ArlRiskClass, number> = {
  1: 0.00522,
  2: 0.01044,
  3: 0.02436,
  4: 0.0435,
  5: 0.0696,
}

export const ARL_LABELS: Record<ArlRiskClass, string> = {
  1: 'I (0,522%)',
  2: 'II (1,044%)',
  3: 'III (2,436%)',
  4: 'IV (4,350%)',
  5: 'V (6,960%)',
}

export const EMPLOYER_PENSION_RATE = 0.12
export const EMPLOYER_CAJA_RATE = 0.04
export const EMPLOYER_HEALTH_RATE = 0.085
export const EMPLOYER_SENA_RATE = 0.02
export const EMPLOYER_ICBF_RATE = 0.03
export const EXONERATION_MAX_SMMLV = 10

export const PROVISION_PRIMA_RATE = 1 / 12
export const PROVISION_CESANTIAS_RATE = 1 / 12
export const PROVISION_INTERESES_RATE = 0.01
export const PROVISION_VACACIONES_RATE = 15 / 360

export interface Employee {
  id: string
  name: string
  role?: string
  contractKind: EmployeeContractKind
  /** Agreed monthly salary (or monthly fees for contractors). */
  monthlySalary: number
  payFrequency: EmployeePayFrequency
  /** Payment days for monthly (1 day) or semimonthly (2 days, e.g. [15, 30]). */
  payDays?: number[]
  /** Anchor ISO date for weekly/biweekly cycles and employment tenure. */
  startDateISO: string
  transportAllowanceMode: 'auto' | 'manual' | 'none'
  manualTransportAllowance?: number
  arlRiskClass: ArlRiskClass
  pocketId: PocketId
  active: boolean
  archivedAtISO?: string
  createdAtISO: string
  updatedAtISO: string
}

export interface BusinessPayrollSettings {
  /** Art. 114-1 E.T. exoneration (health 8.5%, SENA 2%, ICBF 3% for < 10 SMMLV). */
  exoneratedHealthParafiscales: boolean
  /** When true, projects the monthly PILA outflow inside projectCashFlow. */
  includePilaInProjection: boolean
  /** Day of the month when PILA is usually paid (1..31). */
  pilaDueDay: number
}

export type PayrollNoveltyKind =
  | 'overtime'
  | 'bonus'
  | 'commission'
  | 'advance'
  | 'deduction'
  | 'unpaid_leave'

export const PAYROLL_NOVELTY_LABELS: Record<PayrollNoveltyKind, string> = {
  overtime: 'Horas extra',
  bonus: 'Bono',
  commission: 'Comisión',
  advance: 'Adelanto',
  deduction: 'Descuento',
  unpaid_leave: 'Día no laborado',
}

export interface PayrollNovelty {
  id: string
  employeeId: string
  periodKey: string
  kind: PayrollNoveltyKind
  /** Always positive COP integer; sign is determined by `kind`. */
  amount: number
  note?: string
  overtimeHours?: Partial<Record<HourKind, number>>
  createdAtISO: string
}

export interface PayrollRunPayment {
  id: string
  employeeId: string
  periodKey: string
  payDateISO: string
  grossAmount: number
  deductionsAmount: number
  netPaid: number
  pocketId: PocketId
  ledgerEntryId: string
  reversed?: boolean
}

export interface BusinessPayrollState {
  settings: BusinessPayrollSettings
  employees: Employee[]
  novelties: PayrollNovelty[]
  payments: PayrollRunPayment[]
}

export const DEFAULT_BUSINESS_PAYROLL_SETTINGS: BusinessPayrollSettings = {
  exoneratedHealthParafiscales: true,
  includePilaInProjection: false,
  pilaDueDay: 10,
}

export const EMPTY_BUSINESS_PAYROLL_STATE: BusinessPayrollState = {
  settings: { ...DEFAULT_BUSINESS_PAYROLL_SETTINGS },
  employees: [],
  novelties: [],
  payments: [],
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isContractKind(value: unknown): value is EmployeeContractKind {
  return value === 'labor' || value === 'contractor'
}

function isPayFrequency(value: unknown): value is EmployeePayFrequency {
  return (
    value === 'weekly' || value === 'biweekly' || value === 'semimonthly' || value === 'monthly'
  )
}

function isArlRiskClass(value: unknown): value is ArlRiskClass {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

function isNoveltyKind(value: unknown): value is PayrollNoveltyKind {
  return (
    value === 'overtime' ||
    value === 'bonus' ||
    value === 'commission' ||
    value === 'advance' ||
    value === 'deduction' ||
    value === 'unpaid_leave'
  )
}

function isValidDay(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function normalizeSettings(raw: unknown): BusinessPayrollSettings {
  if (!isPlainObject(raw)) return { ...DEFAULT_BUSINESS_PAYROLL_SETTINGS }
  return {
    exoneratedHealthParafiscales:
      typeof raw.exoneratedHealthParafiscales === 'boolean'
        ? raw.exoneratedHealthParafiscales
        : DEFAULT_BUSINESS_PAYROLL_SETTINGS.exoneratedHealthParafiscales,
    includePilaInProjection:
      typeof raw.includePilaInProjection === 'boolean'
        ? raw.includePilaInProjection
        : DEFAULT_BUSINESS_PAYROLL_SETTINGS.includePilaInProjection,
    pilaDueDay: isValidDay(raw.pilaDueDay)
      ? raw.pilaDueDay
      : DEFAULT_BUSINESS_PAYROLL_SETTINGS.pilaDueDay,
  }
}

function normalizeEmployee(raw: unknown): Employee | undefined {
  if (!isPlainObject(raw)) return undefined
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return undefined
  if (typeof raw.name !== 'string' || raw.name.trim() === '') return undefined
  if (!isContractKind(raw.contractKind)) return undefined
  if (!isPositiveFinite(raw.monthlySalary)) return undefined
  if (!isPayFrequency(raw.payFrequency)) return undefined
  if (typeof raw.startDateISO !== 'string' || raw.startDateISO.length < 10) return undefined
  if (typeof raw.pocketId !== 'string' || raw.pocketId.trim() === '') return undefined
  const mode =
    raw.transportAllowanceMode === 'auto' ||
    raw.transportAllowanceMode === 'manual' ||
    raw.transportAllowanceMode === 'none'
      ? raw.transportAllowanceMode
      : 'auto'
  const payDays =
    Array.isArray(raw.payDays) && raw.payDays.every(isValidDay)
      ? Array.from(new Set(raw.payDays)).sort((a, b) => a - b)
      : undefined
  const employee: Employee = {
    id: raw.id,
    name: raw.name.trim(),
    ...(typeof raw.role === 'string' && raw.role.trim() !== '' ? { role: raw.role.trim() } : {}),
    contractKind: raw.contractKind,
    monthlySalary: Math.round(raw.monthlySalary),
    payFrequency: raw.payFrequency,
    ...(payDays && payDays.length > 0 ? { payDays } : {}),
    startDateISO: raw.startDateISO,
    transportAllowanceMode: mode,
    ...(mode === 'manual' && isNonNegativeFinite(raw.manualTransportAllowance)
      ? { manualTransportAllowance: Math.round(raw.manualTransportAllowance) }
      : {}),
    arlRiskClass: isArlRiskClass(raw.arlRiskClass) ? raw.arlRiskClass : 1,
    pocketId: raw.pocketId,
    active: typeof raw.active === 'boolean' ? raw.active : true,
    ...(typeof raw.archivedAtISO === 'string' ? { archivedAtISO: raw.archivedAtISO } : {}),
    createdAtISO: typeof raw.createdAtISO === 'string' ? raw.createdAtISO : raw.startDateISO,
    updatedAtISO: typeof raw.updatedAtISO === 'string' ? raw.updatedAtISO : raw.startDateISO,
  }
  return employee
}

function normalizeNovelty(raw: unknown): PayrollNovelty | undefined {
  if (!isPlainObject(raw)) return undefined
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return undefined
  if (typeof raw.employeeId !== 'string' || raw.employeeId.trim() === '') return undefined
  if (typeof raw.periodKey !== 'string' || raw.periodKey.trim() === '') return undefined
  if (!isNoveltyKind(raw.kind)) return undefined
  if (!isPositiveFinite(raw.amount)) return undefined
  const overtimeHours = isPlainObject(raw.overtimeHours)
    ? (Object.fromEntries(
        Object.entries(raw.overtimeHours).filter(([, value]) => isPositiveFinite(value)),
      ) as Partial<Record<HourKind, number>>)
    : undefined
  return {
    id: raw.id,
    employeeId: raw.employeeId,
    periodKey: raw.periodKey,
    kind: raw.kind,
    amount: Math.round(raw.amount),
    ...(typeof raw.note === 'string' && raw.note.trim() !== '' ? { note: raw.note.trim() } : {}),
    ...(overtimeHours && Object.keys(overtimeHours).length > 0 ? { overtimeHours } : {}),
    createdAtISO: typeof raw.createdAtISO === 'string' ? raw.createdAtISO : '',
  }
}

function normalizePayment(raw: unknown): PayrollRunPayment | undefined {
  if (!isPlainObject(raw)) return undefined
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return undefined
  if (typeof raw.employeeId !== 'string' || raw.employeeId.trim() === '') return undefined
  if (typeof raw.periodKey !== 'string' || raw.periodKey.trim() === '') return undefined
  if (typeof raw.payDateISO !== 'string' || raw.payDateISO.length < 10) return undefined
  if (!isNonNegativeFinite(raw.grossAmount)) return undefined
  if (!isNonNegativeFinite(raw.deductionsAmount)) return undefined
  if (!isNonNegativeFinite(raw.netPaid)) return undefined
  if (typeof raw.pocketId !== 'string' || raw.pocketId.trim() === '') return undefined
  if (typeof raw.ledgerEntryId !== 'string' || raw.ledgerEntryId.trim() === '') return undefined
  return {
    id: raw.id,
    employeeId: raw.employeeId,
    periodKey: raw.periodKey,
    payDateISO: raw.payDateISO,
    grossAmount: Math.round(raw.grossAmount),
    deductionsAmount: Math.round(raw.deductionsAmount),
    netPaid: Math.round(raw.netPaid),
    pocketId: raw.pocketId,
    ledgerEntryId: raw.ledgerEntryId,
    ...(raw.reversed === true ? { reversed: true } : {}),
  }
}

export function normalizeBusinessPayrollState(raw: unknown): BusinessPayrollState | undefined {
  if (!isPlainObject(raw)) return undefined
  const employees = Array.isArray(raw.employees)
    ? raw.employees.map(normalizeEmployee).filter((item): item is Employee => item !== undefined)
    : []
  const novelties = Array.isArray(raw.novelties)
    ? raw.novelties
        .map(normalizeNovelty)
        .filter((item): item is PayrollNovelty => item !== undefined)
    : []
  const payments = Array.isArray(raw.payments)
    ? raw.payments
        .map(normalizePayment)
        .filter((item): item is PayrollRunPayment => item !== undefined)
    : []
  return {
    settings: normalizeSettings(raw.settings),
    employees,
    novelties,
    payments,
  }
}

export function getBusinessPayrollState(state: {
  businessPayroll?: BusinessPayrollState
}): BusinessPayrollState {
  return state.businessPayroll ?? EMPTY_BUSINESS_PAYROLL_STATE
}
