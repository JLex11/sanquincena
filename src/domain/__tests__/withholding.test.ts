import { describe, expect, test } from 'bun:test'
import { estimateMonthlyWithholding } from '../payroll/calculate'

const UVT = 50_000

/** Computes gross salary that yields exact `targetTaxableUvt` when mandatory = 0 and labor exempt cap applies. */
function grossForTaxableUvt(targetTaxableUvt: number): number {
  const capUvt = 790 / 12
  if (targetTaxableUvt <= capUvt * 3) {
    return (targetTaxableUvt / 0.75) * UVT
  }
  return (targetTaxableUvt + capUvt) * UVT
}

describe('payroll.estimateMonthlyWithholding (Art. 383 ET)', () => {
  test('returns zeros for non-positive salary or UVT', () => {
    expect(estimateMonthlyWithholding(0, UVT, 0)).toEqual({
      monthlyTaxableCop: 0,
      taxableUvt: 0,
      estimatedMonthlyCop: 0,
      effectiveRate: 0,
      bracketLabel: '0–95 UVT (0%)',
    })
    expect(estimateMonthlyWithholding(5_000_000, 0, 400_000).estimatedMonthlyCop).toBe(0)
  })

  test('covers all 7 progressive Art. 383 ET brackets', () => {
    const cases: Array<{ uvt: number; label: string; expectedTaxUvt: number }> = [
      { uvt: 80, label: '0–95 UVT (0%)', expectedTaxUvt: 0 },
      { uvt: 120, label: '95–150 UVT (19%)', expectedTaxUvt: (120 - 95) * 0.19 },
      { uvt: 250, label: '150–360 UVT (28%)', expectedTaxUvt: (250 - 150) * 0.28 + 10 },
      { uvt: 500, label: '360–640 UVT (33%)', expectedTaxUvt: (500 - 360) * 0.33 + 69 },
      { uvt: 800, label: '640–945 UVT (35%)', expectedTaxUvt: (800 - 640) * 0.35 + 162 },
      { uvt: 1500, label: '945–2300 UVT (37%)', expectedTaxUvt: (1500 - 945) * 0.37 + 268 },
      { uvt: 2500, label: '>2300 UVT (39%)', expectedTaxUvt: (2500 - 2300) * 0.39 + 770 },
    ]

    for (const c of cases) {
      const gross = grossForTaxableUvt(c.uvt)
      const result = estimateMonthlyWithholding(gross, UVT, 0)
      expect(result.bracketLabel).toBe(c.label)
      expect(result.taxableUvt).toBeCloseTo(c.uvt, 2)
      expect(result.estimatedMonthlyCop).toBeCloseTo(Math.round(c.expectedTaxUvt * UVT), -1)
    }
  })

  test('applies mandatory contributions, extra exempt deductions, and 790/12 UVT cap', () => {
    const gross = 20_000_000
    const mandatory = 1_800_000
    const extraExempt = 2_000_000
    const result = estimateMonthlyWithholding(gross, UVT, mandatory, extraExempt)

    const baseBeforeExempt = gross - mandatory - extraExempt
    const expectedExempt = Math.min(baseBeforeExempt * 0.25, (790 / 12) * UVT)
    const expectedTaxable = Math.round(baseBeforeExempt - expectedExempt)
    expect(result.monthlyTaxableCop).toBe(expectedTaxable)
    expect(result.effectiveRate).toBeCloseTo(result.estimatedMonthlyCop / gross, 6)
  })
})
