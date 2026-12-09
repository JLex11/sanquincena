import { describe, expect, test } from 'bun:test'
import {
  chartRangeFor,
  clipCoordsToRight,
  easeOutCubic,
  lerpChartRange,
  zoomWindowDays,
} from '../src/components/chartGeometry'
import type { DailyProjectionPoint } from '../src/domain/types'

function point(total: number, dateISO = '2026-01-01'): DailyProjectionPoint {
  return {
    dateISO,
    operatingBalance: total,
    remuneratedBalance: 0,
    pocketBalances: {} as DailyProjectionPoint['pocketBalances'],
    total,
    belowFloor: false,
  }
}

describe('chartRangeFor', () => {
  test('falls back to a symmetric range for empty data', () => {
    expect(chartRangeFor([], null, 0)).toEqual({ minVal: -100_000, maxVal: 100_000 })
  })

  test('pads a flat series so the span is never zero', () => {
    const range = chartRangeFor([point(50_000), point(50_000)], null, 0)
    expect(range.maxVal - range.minVal).toBeGreaterThan(0)
    expect(range.minVal).toBeLessThan(50_000)
    expect(range.maxVal).toBeGreaterThan(50_000)
  })

  test('includes simulated points and the liquidity floor in the range', () => {
    const base = [point(100_000), point(200_000)]
    const simulated = [point(50_000), point(300_000)]
    const range = chartRangeFor(base, simulated, 0)
    expect(range.minVal).toBeLessThan(50_000)
    expect(range.maxVal).toBeGreaterThan(300_000)

    const withFloor = chartRangeFor(base, null, 400_000)
    expect(withFloor.maxVal).toBeGreaterThan(400_000)
  })
})

describe('horizon zoom interpolation', () => {
  test('window hits both endpoints in both directions', () => {
    expect(zoomWindowDays(365, 90, 0)).toBeCloseTo(365)
    expect(zoomWindowDays(365, 90, 1)).toBeCloseTo(90)
    expect(zoomWindowDays(90, 365, 0)).toBeCloseTo(90)
    expect(zoomWindowDays(90, 365, 1)).toBeCloseTo(365)
  })

  test('window moves monotonically and geometrically, not linearly', () => {
    const samples = [0, 0.25, 0.5, 0.75, 1].map((t) => zoomWindowDays(90, 365, t))
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]!).toBeGreaterThan(samples[i - 1]!)
    }
    // At the eased midpoint (raw t where easeOutCubic = 0.5) the window is the
    // geometric mean of both horizons, like a constant-speed pinch zoom.
    const tMid = 1 - 0.5 ** (1 / 3)
    expect(easeOutCubic(tMid)).toBeCloseTo(0.5)
    expect(zoomWindowDays(90, 365, tMid)).toBeCloseTo(Math.sqrt(90 * 365), 6)
    expect(zoomWindowDays(365, 90, tMid)).toBeCloseTo(Math.sqrt(90 * 365), 6)
  })

  test('range lerps between horizons with the same easing', () => {
    const from = { minVal: 0, maxVal: 100 }
    const to = { minVal: 100, maxVal: 300 }
    expect(lerpChartRange(from, to, 0)).toEqual(from)
    expect(lerpChartRange(from, to, 1)).toEqual(to)
    const tMid = 1 - 0.5 ** (1 / 3)
    const mid = lerpChartRange(from, to, tMid)
    expect(mid.minVal).toBeCloseTo(50)
    expect(mid.maxVal).toBeCloseTo(200)
  })

  test('progress is clamped to [0, 1]', () => {
    expect(zoomWindowDays(90, 365, -1)).toBeCloseTo(90)
    expect(zoomWindowDays(90, 365, 2)).toBeCloseTo(365)
    expect(easeOutCubic(-1)).toBe(0)
    expect(easeOutCubic(2)).toBe(1)
  })
})

describe('clipCoordsToRight', () => {
  test('keeps points inside the plot untouched', () => {
    const coords = [
      { x: 0, y: 10 },
      { x: 50, y: 20 },
      { x: 100, y: 30 },
    ]
    expect(clipCoordsToRight(coords, 100)).toEqual(coords)
  })

  test('inserts the interpolated crossing point and drops the rest', () => {
    const coords = [
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 300 },
    ]
    expect(clipCoordsToRight(coords, 150)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 150, y: 200 },
    ])
  })

  test('handles empty input and a first point already past the edge', () => {
    expect(clipCoordsToRight([], 100)).toEqual([])
    expect(clipCoordsToRight([{ x: 200, y: 42 }], 100)).toEqual([{ x: 100, y: 42 }])
  })
})
