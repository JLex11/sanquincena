export const PROJECTION_SPARKLINE_HEIGHT = 96

const PAD_TOP = 8
const PAD_BOTTOM = 8
const MIN_BAR_HEIGHT = 2

export interface SparklineBar {
  dateISO: string
  total: number
  height: number
  negative: boolean
  belowFloor?: boolean
}

export interface ProjectionFloorPreset {
  label: string
  amount: number
}

export interface SimulatedProjection {
  points: Array<{ dateISO: string; total: number }>
  endBalance: number
  lowest: { dateISO: string; total: number }
  breaches: number
}

/** Pure bar geometry so the compact chart is testable without rendering. */
export function projectionSparklineBars(
  points: ReadonlyArray<{ dateISO: string; total: number }>,
  height: number,
  floor = 0,
): SparklineBar[] {
  const valid = points.filter((point) => Number.isFinite(point.total))
  if (valid.length === 0) return []

  const safeFloor = Number.isFinite(floor) && floor > 0 ? floor : 0
  const plotHeight = Math.max(1, Math.round(height) - PAD_TOP - PAD_BOTTOM)
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const point of valid) {
    if (point.total < min) min = point.total
    if (point.total > max) max = point.total
  }
  if (max === min) {
    const pad = Math.max(100_000, Math.abs(max) * 0.1)
    min -= pad
    max += pad
  }
  const span = Math.max(1, max - min)

  return valid.map((point) => {
    const ratio = (point.total - min) / span
    const barHeight = Math.max(MIN_BAR_HEIGHT, Math.round(ratio * plotHeight))
    const bar: SparklineBar = {
      dateISO: point.dateISO,
      total: point.total,
      height: Math.min(plotHeight, barHeight),
      negative: point.total < 0,
    }
    if (safeFloor > 0 && point.total < safeFloor) {
      bar.belowFloor = true
    }
    return bar
  })
}

/** Maps a horizontal pointer coordinate inside the sparkline frame to a bar index. */
export function sparklineIndexForX(x: number, width: number, count: number): number | null {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0 || count <= 0) return null
  const ratio = Math.max(0, Math.min(0.9999, x / width))
  return Math.floor(ratio * count)
}

/** Applies a hypothetical one-time purchase and floor across sampled projection points. */
export function simulateProjectionScenario(
  points: ReadonlyArray<{ dateISO: string; total: number }>,
  purchaseAmount: number,
  floor: number,
): SimulatedProjection | null {
  const valid = points.filter((point) => Number.isFinite(point.total))
  if (valid.length === 0) return null
  const purchase =
    Number.isFinite(purchaseAmount) && purchaseAmount > 0 ? Math.round(purchaseAmount) : 0
  const safeFloor = Number.isFinite(floor) && floor >= 0 ? Math.round(floor) : 0

  const shifted = valid.map((point) => ({
    dateISO: point.dateISO,
    total: point.total - purchase,
  }))
  const last = shifted[shifted.length - 1]!
  const lowest = shifted.reduce((best, point) => (point.total < best.total ? point : best))
  const breaches = shifted.filter((point) => point.total < safeFloor).length

  return {
    points: shifted,
    endBalance: last.total,
    lowest,
    breaches,
  }
}

/** Suggested slider ceiling for a hypothetical one-time purchase on this projection. */
export function suggestedProjectionPurchaseMax(
  points: ReadonlyArray<{ dateISO: string; total: number }>,
): number {
  let max = 0
  for (const point of points) {
    if (Number.isFinite(point.total) && point.total > max) max = point.total
  }
  return Math.max(200_000, Math.round(max))
}

/** Readable quick-tap floor presets centered around the user's current liquidity floor. */
export function projectionFloorPresets(baseFloor: number): ProjectionFloorPreset[] {
  const floor = Number.isFinite(baseFloor) && baseFloor > 0 ? Math.round(baseFloor) : 0
  if (floor === 0) {
    return [
      { label: '$0', amount: 0 },
      { label: 'Moderada', amount: 500_000 },
      { label: 'Prudente', amount: 1_500_000 },
    ]
  }
  const prudent = Math.round(floor * 2)
  return [
    { label: 'Sin piso', amount: 0 },
    { label: 'Actual', amount: floor },
    { label: 'Prudente', amount: prudent },
  ]
}
