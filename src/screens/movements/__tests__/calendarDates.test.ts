import { describe, expect, test } from 'bun:test'
import { calendarDays, shiftCalendarMonth } from '../calendarDates'

describe('calendario de movimientos', () => {
  test('comienza en lunes y contiene todos los días de diciembre', () => {
    const days = calendarDays('2026-12')
    expect(days[0]).toBe('2026-11-30')
    expect(days[5]).toBe('2026-12-05')
    expect(days.filter((day) => day?.startsWith('2026-12'))).toHaveLength(31)
    expect(days.at(-1)).toBe('2027-01-10')
  })

  test('siempre ocupa seis semanas para que el alto no salte entre meses', () => {
    // 2027-02 cabía en 4 semanas, 2026-12 en 5 y 2026-08 necesita 6.
    for (const month of ['2027-02', '2026-12', '2026-08']) {
      expect(calendarDays(month)).toHaveLength(42)
    }
    const february = calendarDays('2027-02')
    expect(february.filter((day) => day?.startsWith('2027-02'))).toHaveLength(28)
    expect(february).toContain('2027-03-14')
  })

  test('respeta años bisiestos y cambios de año', () => {
    expect(calendarDays('2024-02')).toContain('2024-02-29')
    expect(calendarDays('2025-02')).not.toContain('2025-02-29')
    expect(shiftCalendarMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftCalendarMonth('2026-01', -1)).toBe('2025-12')
  })

  test('no navega fuera de las fechas ISO admitidas', () => {
    expect(shiftCalendarMonth('0001-01', -1)).toBe('0001-01')
    expect(shiftCalendarMonth('9999-12', 1)).toBe('9999-12')
    expect(calendarDays('9999-12').every((day) => day === null || day <= '9999-12-31')).toBe(true)
  })
})
