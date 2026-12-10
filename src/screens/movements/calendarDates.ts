import { addDaysISO } from '../../domain/format'

/**
 * Monday-first calendar with a fixed six-week grid, so hosts sized to content
 * (fit-to-content sheets) keep a stable height when switching months. Days
 * from adjacent months fill the extra row(s); empty cells keep dates outside
 * the supported ISO range out.
 */
export function calendarDays(monthISO: string): Array<string | null> {
  const year = Number(monthISO.slice(0, 4))
  const month = Number(monthISO.slice(5, 7))
  const first = `${monthISO.slice(0, 7)}-01`
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, 1)
  date.setUTCHours(0, 0, 0, 0)
  const offset = (date.getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, index) => {
    const next = addDaysISO(first, index - offset)
    return /^\d{4}-\d{2}-\d{2}$/.test(next) && next >= '0001-01-01' ? next : null
  })
}

export function shiftCalendarMonth(monthISO: string, delta: number): string {
  const monthIndex = Number(monthISO.slice(0, 4)) * 12 + Number(monthISO.slice(5, 7)) - 1 + delta
  const year = Math.floor(monthIndex / 12)
  if (year < 1 || year > 9999) return monthISO.slice(0, 7)
  return `${String(year).padStart(4, '0')}-${String((monthIndex % 12) + 1).padStart(2, '0')}`
}
