import { describe, expect, test } from 'bun:test'
import { chartScrubIndex, chartStripIndex, chartStripTargets } from '../src/components/chartScrub'

describe('chart scrub position', () => {
  test('Plan aligns taps and drags while keeping the minimum and endpoints reachable', () => {
    const targets = chartStripTargets(
      365,
      16,
      (i) => (i === 3 ? { index: 70, label: 'Mínimo proyectado' } : undefined),
      { width: 320, padding: 6 },
    )
    expect(targets[0]?.index).toBe(0)
    expect(targets[1]?.index).toBe(chartScrubIndex(30, 6, 308, 365))
    expect(targets[3]?.index).toBe(70)
    expect(targets[8]?.index).toBe(chartScrubIndex(170, 6, 308, 365))
    expect(targets[15]?.index).toBe(364)
  })
  test('selects the nearest point at the current touch position', () => {
    expect(chartScrubIndex(6, 6, 300, 101)).toBe(0)
    expect(chartScrubIndex(81, 6, 300, 101)).toBe(25)
    expect(chartScrubIndex(231, 6, 300, 101)).toBe(75)
    expect(chartScrubIndex(306, 6, 300, 101)).toBe(100)
  })
  test('clamps touches beyond the plot and handles degenerate data', () => {
    expect(chartScrubIndex(-100, 6, 300, 101)).toBe(0)
    expect(chartScrubIndex(500, 6, 300, 101)).toBe(100)
    expect(chartScrubIndex(42, 6, 300, 1)).toBe(0)
    expect(chartScrubIndex(6, 6, 0, 101)).toBe(0)
  })
  test('the first two tap strips target today and the last targets the final point', () => {
    expect(chartStripIndex(0, 90, 16)).toBe(0)
    expect(chartStripIndex(1, 90, 16)).toBe(0)
    expect(chartStripIndex(2, 90, 16)).toBe(6)
    expect(chartStripIndex(15, 90, 16)).toBe(89)
    expect(chartStripIndex(0, 1, 16)).toBe(0)
    expect(chartStripIndex(4, 90, 2)).toBe(0)
  })
  test('each point has one accessible target even when multiple strips select the same date', () => {
    for (const count of [0, 1, 4, 15, 90, 365]) {
      const targets = chartStripTargets(count, 16, () => undefined)
      const taps = Array.from({ length: 16 }, (_, i) => chartStripIndex(i, count, 16))
      expect(targets.map((t) => t.index)).toEqual(taps)
      expect(targets.filter((t) => t.accessible).map((t) => t.index)).toEqual(
        count ? [...new Set(taps)] : [],
      )
    }
  })
  test('the annotated strip keeps focus even when its day already has another tap target', () => {
    const targets = chartStripTargets(90, 16, (i) =>
      i === 1 ? { index: 0, label: 'Pago' } : undefined,
    )
    expect(targets[0]).toMatchObject({ index: 0, accessible: false })
    expect(targets[1]).toEqual({ index: 0, accessible: true, annotation: 'Pago' })
  })
})
