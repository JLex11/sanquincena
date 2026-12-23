import { daysBetweenISO } from './format'

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validates both YYYY-MM-DD shape and real calendar dates (rejects e.g. 2026-02-31). */
export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false
  try {
    daysBetweenISO(value, value)
    return true
  } catch {
    return false
  }
}
