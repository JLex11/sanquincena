import { daysBetweenISO } from '../format'
import type { PayrollSalaryChange } from '../types'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
/** COP amounts above this are treated as corrupt payloads (matches normalize.ts). */
const MAX_SAFE_AMOUNT = 1_000_000_000_000
const MAX_ENTRIES = 100

function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}

/**
 * Repairs a salary history coming from storage, a backup or the UI: drops
 * entries with an invalid date or a non-positive/non-finite amount, rounds to
 * whole COP, resolves duplicate effective dates in favour of the LAST entry
 * supplied, sorts ascending by date and caps the length. Pure and total: any
 * input yields a usable (possibly empty) history.
 */
export function sanitizeSalaryChanges(
  entries: ReadonlyArray<PayrollSalaryChange>,
): PayrollSalaryChange[] {
  const byDate = new Map<string, PayrollSalaryChange>()
  for (const entry of entries) {
    if (!entry || !isValidCalendarDate(entry.effectiveFromISO)) continue
    const amount = entry.monthlyAmount
    if (!Number.isFinite(amount) || amount <= 0) continue
    byDate.set(entry.effectiveFromISO, {
      effectiveFromISO: entry.effectiveFromISO,
      monthlyAmount: Math.min(Math.round(amount), MAX_SAFE_AMOUNT),
    })
  }
  return [...byDate.values()]
    .sort((a, b) => a.effectiveFromISO.localeCompare(b.effectiveFromISO))
    .slice(-MAX_ENTRIES)
}

/** The stretch in force on `dateISO`, or undefined when the history starts later. */
export function salaryChangeAt(
  entries: ReadonlyArray<PayrollSalaryChange>,
  dateISO: string,
): PayrollSalaryChange | undefined {
  let active: PayrollSalaryChange | undefined
  for (const entry of entries) {
    if (entry.effectiveFromISO > dateISO) break
    active = entry
  }
  return active
}

/** Inserts or replaces the stretch starting at `change.effectiveFromISO`. */
export function upsertSalaryChange(
  entries: ReadonlyArray<PayrollSalaryChange>,
  change: PayrollSalaryChange,
): PayrollSalaryChange[] {
  return sanitizeSalaryChanges([...entries, change])
}

/** Removes the stretch starting at `fromISO` (no-op when absent). */
export function removeSalaryChange(
  entries: ReadonlyArray<PayrollSalaryChange>,
  fromISO: string,
): PayrollSalaryChange[] {
  return sanitizeSalaryChanges(entries.filter((entry) => entry.effectiveFromISO !== fromISO))
}
