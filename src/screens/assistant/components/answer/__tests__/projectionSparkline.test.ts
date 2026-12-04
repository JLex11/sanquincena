import { describe, expect, test } from 'bun:test'
import { projectionSparklineBars } from '../projectionSparklineGeometry'

describe('projectionSparklineBars', () => {
  test('creates one bar per valid point and clamps to the chart height', () => {
    const bars = projectionSparklineBars(
      [
        { dateISO: '2026-12-01', total: 100 },
        { dateISO: '2026-12-02', total: 200 },
        { dateISO: '2026-12-03', total: Number.NaN },
        { dateISO: '2026-12-04', total: 300 },
      ],
      96,
    )
    expect(bars).toHaveLength(3)
    expect(bars.every((bar) => bar.height >= 2 && bar.height <= 80)).toBe(true)
    expect(bars[bars.length - 1]!.height).toBeGreaterThan(bars[0]!.height)
  })

  test('marks negative points and handles a flat series', () => {
    const bars = projectionSparklineBars(
      [
        { dateISO: '2026-12-01', total: -100 },
        { dateISO: '2026-12-02', total: -100 },
      ],
      96,
    )
    expect(bars.every((bar) => bar.negative)).toBe(true)
    expect(bars.every((bar) => Number.isFinite(bar.height))).toBe(true)
  })

  test('returns an empty array without finite points', () => {
    expect(projectionSparklineBars([], 96)).toEqual([])
    expect(projectionSparklineBars([{ dateISO: 'x', total: Number.NaN }], 96)).toEqual([])
  })
})
