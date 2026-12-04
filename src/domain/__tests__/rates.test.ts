import { describe, expect, test } from 'bun:test'
import { eaToDailyRate, eaToMonthlyRate } from '../rates'

describe('rates', () => {
  test('eaToDailyRate converts positive E.A. rates into exact 365-day compound daily rates', () => {
    const daily = eaToDailyRate(0.11)
    expect(Math.abs((1 + daily) ** 365 - 1.11)).toBeLessThan(1e-12)
  })

  test('eaToMonthlyRate converts positive E.A. rates into exact 12-month compound monthly rates', () => {
    const monthly = eaToMonthlyRate(0.24)
    expect(Math.abs((1 + monthly) ** 12 - 1.24)).toBeLessThan(1e-12)
  })

  test('returns 0 for zero, negative, NaN, and infinite rates', () => {
    for (const rate of [
      0,
      -0,
      -0.15,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      expect(eaToDailyRate(rate)).toBe(0)
      expect(eaToMonthlyRate(rate)).toBe(0)
    }
  })
})
