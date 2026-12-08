import { describe, expect, it } from 'bun:test'
import {
  MAX_WEEKLY_EXTRA_HOURS,
  calculateOvertime,
  monthlyHoursForWeekly,
  ordinaryHourValue,
} from '../overtime'

const salary = 2_100_000
const monthlyHours = 210

describe('ordinaryHourValue', () => {
  it('divides the salary by the monthly hours of the 42-hour week', () => {
    expect(ordinaryHourValue(salary, monthlyHours)).toBe(10_000)
  })

  it('uses 220 hours for the 44-hour week and clamps invalid input', () => {
    expect(ordinaryHourValue(2_200_000, 220)).toBe(10_000)
    expect(ordinaryHourValue(-1, 210)).toBe(0)
    expect(ordinaryHourValue(Number.NaN, 210)).toBe(0)
    expect(ordinaryHourValue(1000, 0)).toBe(0)
  })
})

describe('monthlyHoursForWeekly', () => {
  it('maps the legal workweeks to their monthly divisor', () => {
    expect(monthlyHoursForWeekly(42)).toBe(210)
    expect(monthlyHoursForWeekly(44)).toBe(220)
    expect(monthlyHoursForWeekly(46)).toBe(230)
    expect(monthlyHoursForWeekly(47)).toBe(235)
    expect(monthlyHoursForWeekly(48)).toBe(240)
  })
})

describe('calculateOvertime', () => {
  it('pays a 2h day overtime at 125%', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { extra_day: 2 },
    })
    expect(result.ordinaryHour).toBe(10_000)
    expect(result.lines[0].hourlyPay).toBe(12_500)
    expect(result.total).toBe(25_000)
  })

  it('pays a 2h night overtime at 175% without stacking the night surcharge', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { extra_night: 2 },
    })
    expect(result.lines[0].hourlyPay).toBe(17_500)
    expect(result.total).toBe(35_000)
  })

  it('pays ordinary night hours only the 35% surcharge', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { night_surcharge: 8 },
    })
    expect(result.lines[0].hourlyPay).toBe(3_500)
    expect(result.lines[0].multiplier).toBe(0.35)
    expect(result.total).toBe(28_000)
  })

  it('pays Sunday/holiday hours the full hour plus 90%', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { sunday_day: 8 },
    })
    expect(result.lines[0].hourlyPay).toBe(19_000)
    expect(result.total).toBe(152_000)
  })

  it('pays Sunday/holiday night at 225% and extra combinations at 215%/265%', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { sunday_night: 8, extra_sunday_day: 2, extra_sunday_night: 2 },
    })
    const byKind = Object.fromEntries(result.lines.map((line) => [line.kind, line]))
    expect(byKind.sunday_night.hourlyPay).toBe(22_500)
    expect(byKind.extra_sunday_day.hourlyPay).toBe(21_500)
    expect(byKind.extra_sunday_night.hourlyPay).toBe(26_500)
    expect(result.total).toBe(180_000 + 43_000 + 53_000)
  })

  it('sums mixed lines, counts hours and flags the 12h weekly cap', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { extra_day: 8, extra_night: 6, night_surcharge: 4 },
    })
    expect(result.totalHours).toBe(18)
    expect(result.extraHours).toBe(14)
    expect(result.exceedsWeeklyCap).toBe(true)
    expect(result.exceedsWeeklyCap && result.extraHours > MAX_WEEKLY_EXTRA_HOURS).toBe(true)
    expect(result.total).toBe(
      result.lines.reduce((sum, line) => sum + line.total, 0),
    )
  })

  it('ignores negative, missing and non-finite hours', () => {
    const result = calculateOvertime({
      monthlySalary: salary,
      monthlyHours,
      hours: { extra_day: -2, extra_night: Number.NaN, sunday_day: 0 },
    })
    expect(result.lines).toHaveLength(0)
    expect(result.total).toBe(0)
    expect(result.totalHours).toBe(0)
    expect(result.exceedsWeeklyCap).toBe(false)
  })
})
