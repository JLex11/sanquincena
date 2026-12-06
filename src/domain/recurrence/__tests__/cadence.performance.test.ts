import { describe, expect, test } from 'bun:test'
import {
  addDaysISO,
  clampISODay,
  daysBetweenISO,
  inferCadence,
  isValidISODate,
  parseISODateSafe,
} from '../cadence'

describe('cadence — aritmética de fechas', () => {
  test('validates leap years and rejects impossible days', () => {
    expect(parseISODateSafe('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(parseISODateSafe('2025-02-29')).toBeNull()
    expect(parseISODateSafe('2000-02-29')).toEqual({ year: 2000, month: 2, day: 29 })
    expect(parseISODateSafe('1900-02-29')).toBeNull()
    expect(parseISODateSafe('2026-00-10')).toBeNull()
    expect(parseISODateSafe('2026-13-10')).toBeNull()
    expect(parseISODateSafe('2026-04-31')).toBeNull()
    expect(parseISODateSafe('2026-04-30')).toEqual({ year: 2026, month: 4, day: 30 })
    expect(isValidISODate('no-es-fecha')).toBe(false)
  })

  test('adds days across month, year and century boundaries', () => {
    expect(addDaysISO('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDaysISO('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDaysISO('2023-12-31', 1)).toBe('2024-01-01')
    expect(addDaysISO('2000-02-28', 1)).toBe('2000-02-29')
    expect(addDaysISO('1900-02-28', 1)).toBe('1900-03-01')
    expect(addDaysISO('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDaysISO('2026-01-01', 365)).toBe('2027-01-01')
    expect(addDaysISO('2024-01-01', 366)).toBe('2025-01-01')
  })

  test('daysBetweenISO is symmetric and counts leap days', () => {
    expect(daysBetweenISO('2024-02-28', '2024-03-01')).toBe(2)
    expect(daysBetweenISO('2024-03-01', '2024-02-28')).toBe(-2)
    expect(daysBetweenISO('2023-12-31', '2024-01-01')).toBe(1)
    expect(daysBetweenISO('2000-01-01', '2025-01-01')).toBe(9132)
    expect(daysBetweenISO('2026-01-01', '2026-01-01')).toBe(0)
    expect(daysBetweenISO('roto', '2026-01-01')).toBeNull()
  })

  test('clampISODay keeps the requested day whenever the month allows it', () => {
    expect(clampISODay(2026, 1, 31)).toBe('2026-01-31')
    expect(clampISODay(2026, 2, 31)).toBe('2026-02-28')
    expect(clampISODay(2024, 2, 31)).toBe('2024-02-29')
    expect(clampISODay(2026, 4, 31)).toBe('2026-04-30')
    expect(clampISODay(2026, 5, 0)).toBe('2026-05-01')
  })

  test('monthly cadence still detects month-end series after the arithmetic rewrite', () => {
    const fit = inferCadence(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
    expect(fit?.cadence).toBe('monthly')
    expect(fit?.anchorDay).toBe(31)
    expect(fit?.coverage).toBe(1)
  })

  test('a series with a single missed month still fits monthly', () => {
    const fit = inferCadence(['2026-01-31', '2026-03-31', '2026-04-30'])
    expect(fit?.cadence).toBe('monthly')
    expect(fit?.coverage).toBe(0.75)
  })
})
