import { daysBetweenISO, todayISODate } from '../format'
import type {
  MovementRule,
  PayrollParametersOverride,
  PayrollProfile,
  PayrollScheduledRule,
} from '../types'
import { sanitizeSalaryChanges } from './salaryHistory'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const YEAR_KEY = /^\d{4}$/
/** COP amounts above this are treated as corrupt payloads. */
const MAX_SAFE_AMOUNT = 1_000_000_000_000
const MAX_ACKNOWLEDGED_KEYS = 20

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.round(value), MAX_SAFE_AMOUNT)
    : fallback
}

function optionalNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.round(value), MAX_SAFE_AMOUNT)
    : undefined
}

function isISODate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE.test(value)
}

function isValidCalendarDate(value: unknown): value is string {
  if (!isISODate(value)) return false
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function normalizeVacationMap(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {}
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!YEAR_KEY.test(key)) continue
    const days = optionalNonNegative(value)
    if (days !== undefined) result[key] = days
  }
  return result
}

function normalizeParametersOverrides(raw: unknown): Record<string, PayrollParametersOverride> {
  if (!isRecord(raw)) return {}
  const result: Record<string, PayrollParametersOverride> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!YEAR_KEY.test(key) || !isRecord(value)) continue
    const override: PayrollParametersOverride = {}
    const smmlv = optionalNonNegative(value.smmlv)
    const transportAllowance = optionalNonNegative(value.transportAllowance)
    const uvt = optionalNonNegative(value.uvt)
    if (smmlv !== undefined && smmlv > 0) override.smmlv = smmlv
    if (transportAllowance !== undefined && transportAllowance > 0) {
      override.transportAllowance = transportAllowance
    }
    if (uvt !== undefined && uvt > 0) override.uvt = uvt
    if (Object.keys(override).length > 0) result[key] = override
  }
  return result
}

function normalizeAcknowledged(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (text(key) !== undefined && isValidCalendarDate(value)) result[key] = value
  }
  return Object.fromEntries(
    Object.entries(result)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, MAX_ACKNOWLEDGED_KEYS),
  )
}

function normalizeDismissedKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return [
    ...new Set(
      raw.map((value) => text(value)).filter((value): value is string => value !== undefined),
    ),
  ].slice(-MAX_ACKNOWLEDGED_KEYS)
}

function normalizeScheduled(raw: unknown): PayrollScheduledRule[] {
  if (!Array.isArray(raw)) return []
  const byPeriod = new Map<string, PayrollScheduledRule>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    const periodKey = text(item.periodKey)
    const ruleId = text(item.ruleId)
    const concept = item.concept
    if (
      periodKey === undefined ||
      ruleId === undefined ||
      (concept !== 'prima_junio' && concept !== 'prima_diciembre' && concept !== 'intereses')
    ) {
      continue
    }
    if (!isValidCalendarDate(item.dateISO)) continue
    const amount = nonNegative(item.amount)
    const syncedAmount =
      typeof item.syncedAmount === 'number' && Number.isFinite(item.syncedAmount)
        ? Math.min(MAX_SAFE_AMOUNT, Math.max(0, Math.round(item.syncedAmount)))
        : amount
    byPeriod.set(periodKey, {
      periodKey,
      concept,
      ruleId,
      amount,
      dateISO: item.dateISO,
      syncedAmount,
      ...(item.manualOverride === true ? { manualOverride: true } : {}),
    })
  }
  return [...byPeriod.values()].sort((a, b) => a.dateISO.localeCompare(b.dateISO))
}

function normalizeSalaryHistory(raw: unknown): PayrollProfile['salaryHistory'] {
  if (!Array.isArray(raw)) return undefined
  const candidates = raw.filter(isRecord).map((entry) => ({
    effectiveFromISO: entry.effectiveFromISO as string,
    monthlyAmount: entry.monthlyAmount as number,
  }))
  const clean = sanitizeSalaryChanges(candidates)
  return clean.length > 0 ? clean : undefined
}

function normalizeScheduleSettings(raw: unknown): PayrollProfile['schedule'] {
  const record = isRecord(raw) ? raw : {}
  return {
    prima: record.prima !== false,
    intereses: record.intereses !== false,
    cesantiasReminder: record.cesantiasReminder !== false,
    pocketId: text(record.pocketId) ?? 'operating',
  }
}

/**
 * Repairs a persisted payroll profile. Returns undefined when the document is
 * not recognizable, so the caller can drop only the payroll field without
 * touching the rest of the financial state.
 */
export function normalizePayrollProfile(
  raw: unknown,
  fallbackISO: string = todayISODate(),
): PayrollProfile | undefined {
  if (!isRecord(raw)) return undefined
  if (raw.version !== undefined && raw.version !== 1) return undefined
  if (!isValidCalendarDate(raw.employmentStartISO)) return undefined

  const salaryMode = raw.salaryMode === 'detected' ? 'detected' : 'manual'
  const salaryInputMode = raw.salaryInputMode === 'net' ? 'net' : 'gross'
  const salaryRuleIds = Array.isArray(raw.salaryRuleIds)
    ? [
        ...new Set(
          raw.salaryRuleIds
            .map((value) => text(value))
            .filter((value): value is string => value !== undefined),
        ),
      ]
    : []
  const salaryHistory = normalizeSalaryHistory(raw.salaryHistory)
  const transportMode =
    raw.transportAllowanceMode === 'manual' || raw.transportAllowanceMode === 'none'
      ? raw.transportAllowanceMode
      : 'auto'

  return {
    version: 1,
    enabled: raw.enabled !== false,
    salaryMode,
    salaryRuleIds,
    ...(optionalNonNegative(raw.manualMonthlySalary) !== undefined
      ? { manualMonthlySalary: optionalNonNegative(raw.manualMonthlySalary) }
      : {}),
    salaryInputMode,
    ...(salaryHistory !== undefined ? { salaryHistory } : {}),
    employmentStartISO: raw.employmentStartISO,
    employmentStartSource: raw.employmentStartSource === 'salary' ? 'salary' : 'manual',
    variableMonthlyPay: nonNegative(raw.variableMonthlyPay),
    transportAllowanceMode: transportMode,
    ...(optionalNonNegative(raw.manualTransportAllowance) !== undefined
      ? { manualTransportAllowance: optionalNonNegative(raw.manualTransportAllowance) }
      : {}),
    ...(optionalNonNegative(raw.monthlyWithholding) !== undefined
      ? { monthlyWithholding: optionalNonNegative(raw.monthlyWithholding) }
      : {}),
    vacationTakenByYear: normalizeVacationMap(raw.vacationTakenByYear),
    vacationCarryoverDays: nonNegative(raw.vacationCarryoverDays),
    parametersOverrides: normalizeParametersOverrides(raw.parametersOverrides),
    cesantiasAcknowledged: normalizeAcknowledged(raw.cesantiasAcknowledged),
    dismissedPeriodKeys: normalizeDismissedKeys(raw.dismissedPeriodKeys),
    schedule: normalizeScheduleSettings(raw.schedule),
    scheduled: normalizeScheduled(raw.scheduled),
    createdAtISO: isValidCalendarDate(raw.createdAtISO) ? raw.createdAtISO : fallbackISO,
    updatedAtISO: isValidCalendarDate(raw.updatedAtISO) ? raw.updatedAtISO : fallbackISO,
  }
}

/** True when the rule is one this module created (safe to adopt or replace). */
export function isPayrollRule(rule: MovementRule): boolean {
  return rule.category === 'Prestaciones' || rule.id.startsWith('payroll-')
}
