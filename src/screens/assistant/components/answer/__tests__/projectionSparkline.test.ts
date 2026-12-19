import { describe, expect, test } from 'bun:test'
import {
  projectionFloorPresets,
  projectionSparklineBars,
  simulateProjectionScenario,
  sparklineIndexForX,
  suggestedProjectionPurchaseMax,
} from '../projectionSparklineGeometry'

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

  test('marks bars below the liquidity floor when a positive floor is given', () => {
    const bars = projectionSparklineBars(
      [
        { dateISO: '2026-12-01', total: 600_000 },
        { dateISO: '2026-12-02', total: 300_000 },
        { dateISO: '2026-12-03', total: -50_000 },
      ],
      96,
      500_000,
    )
    expect(bars[0]?.belowFloor).toBeUndefined()
    expect(bars[1]?.belowFloor).toBe(true)
    expect(bars[2]?.negative).toBe(true)
    expect(bars[2]?.belowFloor).toBe(true)
  })
})

describe('sparklineIndexForX', () => {
  test('maps coordinates safely to valid bar indexes', () => {
    expect(sparklineIndexForX(-10, 200, 4)).toBe(0)
    expect(sparklineIndexForX(0, 200, 4)).toBe(0)
    expect(sparklineIndexForX(100, 200, 4)).toBe(2)
    expect(sparklineIndexForX(250, 200, 4)).toBe(3)
    expect(sparklineIndexForX(50, 0, 4)).toBeNull()
    expect(sparklineIndexForX(50, 200, 0)).toBeNull()
  })
})

describe('simulateProjectionScenario', () => {
  test('shifts points by a hypothetical purchase and recounts floor breaches', () => {
    const points = [
      { dateISO: '2026-12-01', total: 1_000_000 },
      { dateISO: '2026-12-02', total: 700_000 },
      { dateISO: '2026-12-03', total: 1_200_000 },
    ]
    const simulated = simulateProjectionScenario(points, 300_000, 500_000)
    expect(simulated?.endBalance).toBe(900_000)
    expect(simulated?.lowest).toEqual({ dateISO: '2026-12-02', total: 400_000 })
    expect(simulated?.breaches).toBe(1)
    expect(simulateProjectionScenario([], 100_000, 0)).toBeNull()
  })
})

describe('projectionFloorPresets and suggestedProjectionPurchaseMax', () => {
  test('builds readable floor presets and purchase ceiling', () => {
    expect(projectionFloorPresets(0)).toEqual([
      { label: '$0', amount: 0 },
      { label: 'Moderada', amount: 500_000 },
      { label: 'Prudente', amount: 1_500_000 },
    ])
    expect(projectionFloorPresets(400_000)).toEqual([
      { label: 'Sin piso', amount: 0 },
      { label: 'Actual', amount: 400_000 },
      { label: 'Prudente', amount: 800_000 },
    ])
    expect(
      suggestedProjectionPurchaseMax([
        { dateISO: '2026-12-01', total: 50_000 },
        { dateISO: '2026-12-02', total: 1_450_000 },
      ]),
    ).toBe(1_450_000)
    expect(suggestedProjectionPurchaseMax([{ dateISO: '2026-12-01', total: 50_000 }])).toBe(200_000)
  })
})
