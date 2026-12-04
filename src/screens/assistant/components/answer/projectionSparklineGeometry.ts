export const PROJECTION_SPARKLINE_HEIGHT = 96

const PAD_TOP = 8
const PAD_BOTTOM = 8
const MIN_BAR_HEIGHT = 2

export interface SparklineBar {
  dateISO: string
  total: number
  height: number
  negative: boolean
}

/** Pure bar geometry so the compact chart is testable without rendering. */
export function projectionSparklineBars(
  points: ReadonlyArray<{ dateISO: string; total: number }>,
  height: number,
): SparklineBar[] {
  const valid = points.filter((point) => Number.isFinite(point.total))
  if (valid.length === 0) return []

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
    return {
      dateISO: point.dateISO,
      total: point.total,
      height: Math.min(plotHeight, barHeight),
      negative: point.total < 0,
    }
  })
}
