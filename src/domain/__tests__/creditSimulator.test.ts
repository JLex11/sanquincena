import { describe, expect, it } from 'bun:test'
import { compareCreditOffers, evaluateCreditOffer } from '../creditSimulator'

describe('evaluateCreditOffer', () => {
  it('rounds the quote and keeps the principal intact', () => {
    const result = evaluateCreditOffer({
      name: '  Banco A ',
      principal: 1200000,
      annualRateEA: 0.24,
      termMonths: 12,
    })
    expect(result.name).toBe('Banco A')
    expect(result.principal).toBe(1200000)
    expect(result.termMonths).toBe(12)
    expect(result.monthlyPayment).toBeGreaterThan(0)
    expect(result.totalPaid).toBeGreaterThanOrEqual(result.monthlyPayment * 11)
    expect(result.totalPaid).toBeLessThanOrEqual(result.monthlyPayment * 12)
    expect(result.totalInterest).toBeCloseTo(result.totalPaid - 1200000, 5)
  })

  it('includes the rounding residual left at the end of the term', () => {
    // The rounded French payment (95,016) leaves $3 of balance after the
    // 12th quota; that residual is still owed and must count as paid.
    const result = evaluateCreditOffer({
      name: 'Residual',
      principal: 1_000_003,
      annualRateEA: 0.28,
      termMonths: 12,
    })
    expect(result.monthlyPayment).toBe(95_016)
    expect(result.totalPaid).toBe(1_140_195)
    expect(result.totalInterest).toBe(140_192)
  })

  it('flags offers whose payment never amortizes within the term', () => {
    const result = evaluateCreditOffer({
      name: 'Imposible',
      principal: 1_000_000,
      annualRateEA: 3,
      termMonths: 120,
    })
    expect(result.payoffWithinTerm).toBe(false)

    const comparison = compareCreditOffers([
      { name: 'Imposible', principal: 1_000_000, annualRateEA: 3, termMonths: 120 },
      { name: 'Normal', principal: 1_000_000, annualRateEA: 0.2, termMonths: 12 },
    ])
    expect(comparison.cheapestIndex).toBe(1)
    expect(comparison.savings).toBe(0)
  })

  it('does not call an offer settled when the term-end residual exceeds one payment', () => {
    const result = evaluateCreditOffer({
      name: 'Residual gigante',
      principal: 100_000,
      annualRateEA: 2,
      termMonths: 98,
    })
    // The rounded payment leaves 42,406 of the 100,000 principal behind —
    // far more than one 9,588 quota — so this does not settle within term.
    expect(result.payoffWithinTerm).toBe(false)
  })

  it('charges no interest at 0% E.A.', () => {
    const result = evaluateCreditOffer({
      name: 'Sin interés',
      principal: 600000,
      annualRateEA: 0,
      termMonths: 6,
    })
    expect(result.monthlyPayment).toBe(100000)
    expect(result.totalInterest).toBe(0)
  })

  it('clamps terms and ignores invalid numbers', () => {
    const result = evaluateCreditOffer({
      name: '',
      principal: Number.NaN,
      annualRateEA: Number.POSITIVE_INFINITY,
      termMonths: 500,
    })
    expect(result.name).toBe('Oferta')
    expect(result.principal).toBe(0)
    expect(result.annualRateEA).toBe(0)
    expect(result.termMonths).toBe(120)
    expect(result.monthlyPayment).toBe(0)
    expect(result.totalInterest).toBe(0)
  })
})

describe('compareCreditOffers', () => {
  it('picks the offer with the lowest total paid', () => {
    const comparison = compareCreditOffers([
      { name: 'A', principal: 2000000, annualRateEA: 0.32, termMonths: 12 },
      { name: 'B', principal: 2000000, annualRateEA: 0.18, termMonths: 12 },
      { name: 'C', principal: 2000000, annualRateEA: 0.25, termMonths: 18 },
    ])
    expect(comparison.cheapestIndex).toBe(1)
    expect(comparison.savings).toBeGreaterThan(0)
    expect(comparison.offers[1].totalPaid).toBeLessThan(comparison.offers[0].totalPaid)
  })

  it('returns no winner when every offer has an empty principal', () => {
    const comparison = compareCreditOffers([
      { name: 'A', principal: 0, annualRateEA: 0.2, termMonths: 12 },
      { name: 'B', principal: 0, annualRateEA: 0.3, termMonths: 6 },
    ])
    expect(comparison.cheapestIndex).toBeNull()
    expect(comparison.savings).toBe(0)
  })

  it('reports zero savings for identical offers', () => {
    const comparison = compareCreditOffers([
      { name: 'A', principal: 900000, annualRateEA: 0.2, termMonths: 12 },
      { name: 'B', principal: 900000, annualRateEA: 0.2, termMonths: 12 },
    ])
    expect(comparison.cheapestIndex).toBe(0)
    expect(comparison.savings).toBe(0)
  })
})
