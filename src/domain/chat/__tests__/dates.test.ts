import { describe, expect, test } from 'bun:test'
import { parseDates } from '../dates'
import type { DateEntity } from '../types'

const TODAY = '2026-12-04'

function expectDate(
  text: string,
  dateISO: string,
  precision: DateEntity['precision'],
  todayISO = TODAY,
): DateEntity {
  const dates = parseDates(text, todayISO)
  expect(dates).toHaveLength(1)
  const date = dates[0]
  expect(date?.dateISO).toBe(dateISO)
  expect(date?.precision).toBe(precision)
  return date as DateEntity
}

describe('parseDates relative expressions', () => {
  test('resolves hoy, ayer, anteayer, manana and pasado manana', () => {
    expectDate('hoy', '2026-12-04', 'relative')
    expectDate('ayer', '2026-12-03', 'relative')
    expectDate('anteayer', '2026-12-02', 'relative')
    expectDate('manana', '2026-12-05', 'relative')
    expectDate('pasado manana', '2026-12-06', 'relative')
  })

  test('resolves en N dias, dentro de N dias and singular dia', () => {
    expectDate('en 3 dias', '2026-12-07', 'relative')
    expectDate('dentro de 5 dias', '2026-12-09', 'relative')
    expectDate('en 1 dia', '2026-12-05', 'relative')
    expectDate('en 0 dias', '2026-12-04', 'relative')
  })

  test('resolves en N semanas', () => {
    expectDate('en 2 semanas', '2026-12-18', 'relative')
    expectDate('dentro de 1 semana', '2026-12-11', 'relative')
  })

  test('resolves en N meses keeping the same day', () => {
    expectDate('en 1 mes', '2027-01-04', 'relative')
    expectDate('dentro de 2 meses', '2027-02-04', 'relative')
  })

  test('clamps the day when the target month is shorter', () => {
    expectDate('en 1 mes', '2026-02-28', 'relative', '2026-01-31')
    expectDate('en 1 mes', '2028-02-29', 'relative', '2028-01-31')
    expectDate('en 1 mes', '2026-04-30', 'relative', '2026-03-31')
  })
})

describe('parseDates weekdays', () => {
  test('el lunes and proximo lunes pick the next strictly later occurrence', () => {
    expectDate('el lunes', '2026-12-07', 'weekday')
    expectDate('proximo lunes', '2026-12-07', 'weekday')
    expectDate('el proximo lunes', '2026-12-07', 'weekday')
  })

  test('el viernes skips today because it must be strictly later', () => {
    expectDate('el viernes', '2026-12-11', 'weekday')
  })

  test('este lunes returns the Monday of the current week, even in the past', () => {
    expectDate('este lunes', '2026-11-30', 'weekday')
    expectDate('este lunes', '2026-12-07', 'weekday', '2026-12-07')
  })

  test('resolves a bare weekday as the next occurrence', () => {
    expectDate('sabado', '2026-12-05', 'weekday')
    expectDate('domingo', '2026-12-06', 'weekday')
  })
})

describe('parseDates end of month', () => {
  test('fin de mes variants resolve to the last day of the current month', () => {
    expectDate('fin de mes', '2026-12-31', 'exact')
    expectDate('a fin de mes', '2026-12-31', 'exact')
    expectDate('fin del mes', '2026-12-31', 'exact')
    expectDate('fin de mes', '2026-02-28', 'exact', '2026-02-10')
    expectDate('fin de mes', '2028-02-29', 'exact', '2028-02-10')
  })
})

describe('parseDates day of month', () => {
  test('el 15 and el dia 15 resolve within the current month', () => {
    expectDate('el 15', '2026-12-15', 'day_of_month')
    expectDate('el dia 15', '2026-12-15', 'day_of_month')
    expectDate('el 4', '2026-12-04', 'day_of_month')
  })

  test('el 1 rolls over to the next month', () => {
    expectDate('el 1', '2027-01-01', 'day_of_month')
  })

  test('clamps the day when the target month is shorter', () => {
    expectDate('el 31', '2026-04-30', 'day_of_month', '2026-04-15')
    expectDate('el 31', '2026-02-28', 'day_of_month', '2026-02-10')
  })
})

describe('parseDates exact dates', () => {
  test('resolves the nearest year for a day and month', () => {
    expectDate('30 de noviembre', '2026-11-30', 'exact')
    expectDate('4 de diciembre', '2026-12-04', 'exact')
    expectDate('5 de diciembre', '2026-12-05', 'exact')
    expectDate('1 de enero', '2027-01-01', 'exact')
    expectDate('30 de diciembre', '2025-12-30', 'exact', '2026-01-02')
  })

  test('accepts month abbreviations and the form without de', () => {
    expectDate('30 de nov', '2026-11-30', 'exact')
    expectDate('30 noviembre', '2026-11-30', 'exact')
    expectDate('15 dic', '2026-12-15', 'exact')
  })

  test('honors an explicit year even when the date already passed', () => {
    expectDate('30 de noviembre de 2026', '2026-11-30', 'exact')
    expectDate('1 de enero de 2028', '2028-01-01', 'exact')
  })

  test('numeric day/month resolves the nearest year', () => {
    expectDate('15/12', '2026-12-15', 'exact')
    expectDate('15/1', '2027-01-15', 'exact')
    expectDate('4/12', '2026-12-04', 'exact')
    expectDate('30/12', '2025-12-30', 'exact', '2026-01-02')
  })

  test('numeric day/month/year honors the explicit year', () => {
    expectDate('15/12/2027', '2027-12-15', 'exact')
    expectDate('01/01/2028', '2028-01-01', 'exact')
  })

  test('clamps invalid days to the last day of the month', () => {
    expectDate('31 de febrero de 2026', '2026-02-28', 'exact')
    expectDate('31 de febrero de 2028', '2028-02-29', 'exact')
    expectDate('31/02/2026', '2026-02-28', 'exact')
  })
})

describe('parseDates rejection and spans', () => {
  test('bare numbers without a marker are not dates', () => {
    expect(parseDates('15', TODAY)).toEqual([])
    expect(parseDates('2026', TODAY)).toEqual([])
    expect(parseDates('gaste 45 mil', TODAY)).toEqual([])
  })

  test('does not match words inside other words', () => {
    expect(parseDates('hoyos', TODAY)).toEqual([])
    expect(parseDates('mananass', TODAY)).toEqual([])
    expectDate('anteayer', '2026-12-02', 'relative')
  })

  test('an amount next to a weekday only yields the weekday date', () => {
    const dates = parseDates('gaste 45 mil el sabado', TODAY)
    expect(dates).toHaveLength(1)
    expect(dates[0]?.dateISO).toBe('2026-12-05')
    expect(dates[0]?.raw).toBe('el sabado')
  })

  test('the longest match wins over shorter overlapping fragments', () => {
    const dates = parseDates('el 15 de noviembre', TODAY)
    expect(dates).toHaveLength(1)
    expect(dates[0]?.dateISO).toBe('2026-11-15')
    expect(dates[0]?.raw).toBe('el 15 de noviembre')
  })

  test('returns entities sorted by start without overlaps', () => {
    const dates = parseDates('hoy y manana', TODAY)
    expect(dates.map((date) => date.raw)).toEqual(['hoy', 'manana'])
    expect(dates.map((date) => date.dateISO)).toEqual(['2026-12-04', '2026-12-05'])
  })

  test('spans are exclusive and raw is the exact slice', () => {
    const text = 'pago el lunes y el 15'
    const dates = parseDates(text, TODAY)
    expect(dates.map((date) => date.raw)).toEqual(['el lunes', 'el 15'])
    for (const date of dates) {
      expect(text.slice(date.start, date.end)).toBe(date.raw)
    }
  })

  test('returns an empty array for empty text', () => {
    expect(parseDates('', TODAY)).toEqual([])
  })

  test('rejects impossible months and malformed numeric dates', () => {
    expect(parseDates('15/13', TODAY)).toEqual([])
    expect(parseDates('32/12', TODAY)).toEqual([])
    expect(parseDates('15/12/2', TODAY)).toEqual([])
  })
})
