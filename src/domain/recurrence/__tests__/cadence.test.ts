import { describe, expect, test } from 'bun:test'
import {
  addDaysISO,
  cadenceToFrequency,
  clampISODay,
  daysBetweenISO,
  frequencyToCadence,
  inferCadence,
  isValidISODate,
  nextCadenceDateISO,
  parseISODateSafe,
  recurrenceCadenceLabel,
} from '../cadence'

describe('cadence mapping', () => {
  test('maps every cadence to its movement frequency and back', () => {
    expect(cadenceToFrequency('weekly')).toBe('weekly')
    expect(cadenceToFrequency('biweekly')).toBe('biweekly')
    expect(cadenceToFrequency('monthly')).toBe('monthly')
    expect(cadenceToFrequency('semiannual')).toBe('semiannual')

    expect(frequencyToCadence('weekly')).toBe('weekly')
    expect(frequencyToCadence('biweekly')).toBe('biweekly')
    expect(frequencyToCadence('monthly')).toBe('monthly')
    expect(frequencyToCadence('semiannual')).toBe('semiannual')
    expect(frequencyToCadence('once')).toBeNull()
    expect(frequencyToCadence('monthly_buffer')).toBeNull()
  })

  test('exposes Spanish labels', () => {
    expect(recurrenceCadenceLabel('weekly')).toBe('cada semana')
    expect(recurrenceCadenceLabel('biweekly')).toBe('cada quincena')
    expect(recurrenceCadenceLabel('monthly')).toBe('cada mes')
    expect(recurrenceCadenceLabel('semiannual')).toBe('cada 6 meses')
  })
})

describe('safe ISO helpers', () => {
  test('reject malformed dates instead of throwing', () => {
    expect(isValidISODate('2026-02-29')).toBe(false)
    expect(isValidISODate('2026-13-01')).toBe(false)
    expect(isValidISODate('not-a-date')).toBe(false)
    expect(isValidISODate('2024-02-29')).toBe(true)
    expect(parseISODateSafe('2026-03-10')).toEqual({ year: 2026, month: 3, day: 10 })
    expect(parseISODateSafe('2026-03-1')).toBeNull()
  })

  test('clamp month-end days and add days without throwing', () => {
    expect(clampISODay(2026, 2, 31)).toBe('2026-02-28')
    expect(clampISODay(2024, 2, 31)).toBe('2024-02-29')
    expect(addDaysISO('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDaysISO('not-a-date', 1)).toBeNull()
    expect(daysBetweenISO('2026-01-31', '2026-02-28')).toBe(28)
    expect(daysBetweenISO('not-a-date', '2026-02-28')).toBeNull()
  })
})

describe('inferCadence', () => {
  test('requires at least three valid occurrences', () => {
    expect(inferCadence([])).toBeNull()
    expect(inferCadence(['2026-01-05'])).toBeNull()
    expect(inferCadence(['2026-01-05', '2026-02-05'])).toBeNull()
    expect(inferCadence(['2026-01-05', 'not-a-date', '2026-03-05'])).toBeNull()
  })

  test('distinguishes weekly from biweekly', () => {
    const weekly = inferCadence(['2026-01-05', '2026-01-12', '2026-01-19'])
    const biweekly = inferCadence(['2026-01-05', '2026-01-19', '2026-02-02'])

    expect(weekly?.cadence).toBe('weekly')
    expect(weekly?.medianGapDays).toBe(7)
    expect(biweekly?.cadence).toBe('biweekly')
    expect(biweekly?.medianGapDays).toBe(14)
  })

  test('clamps a monthly series anchored on the 31st', () => {
    const fit = inferCadence(['2026-01-31', '2026-02-28', '2026-03-31'])

    expect(fit?.cadence).toBe('monthly')
    expect(fit?.anchorDay).toBe(31)
    expect(fit?.coverage).toBe(1)
  })

  test('rejects gaps larger than one missed slot', () => {
    expect(inferCadence(['2026-01-05', '2026-02-16', '2026-03-30'])).toBeNull()
  })
})

describe('nextCadenceDateISO', () => {
  test('steps weekly and rolls past today', () => {
    expect(
      nextCadenceDateISO({
        cadence: 'weekly',
        firstDateISO: '2026-01-05',
        lastDateISO: '2026-01-26',
        todayISO: '2026-02-10',
      }),
    ).toBe('2026-02-16')
  })

  test('keeps the monthly anchor day with month-end clamp', () => {
    expect(
      nextCadenceDateISO({
        cadence: 'monthly',
        firstDateISO: '2026-01-31',
        lastDateISO: '2026-03-31',
        todayISO: '2026-04-01',
        anchorDay: 31,
      }),
    ).toBe('2026-04-30')
  })

  test('advances semiannual from the first month', () => {
    expect(
      nextCadenceDateISO({
        cadence: 'semiannual',
        firstDateISO: '2025-01-15',
        lastDateISO: '2026-01-15',
        todayISO: '2026-02-01',
        anchorDay: 15,
      }),
    ).toBe('2026-07-15')
  })

  test('returns undefined for an invalid last date', () => {
    expect(
      nextCadenceDateISO({
        cadence: 'monthly',
        firstDateISO: '2026-01-05',
        lastDateISO: 'not-a-date',
        todayISO: '2026-03-10',
      }),
    ).toBeUndefined()
  })
})
