import type { DailyProjectionPoint } from '../domain/types'

export interface ChartRange {
  readonly minVal: number
  readonly maxVal: number
}

export interface ChartCoord {
  readonly x: number
  readonly y: number
}

/**
 * Y axis range for a series. Falls back to a symmetric range for empty data and
 * pads a flat series so the plot never divides by a zero span. The liquidity
 * floor participates so its line always lands inside the plot.
 */
export function chartRangeFor(
  points: readonly DailyProjectionPoint[],
  simulatedPoints: readonly DailyProjectionPoint[] | null | undefined,
  liquidityFloor: number,
): ChartRange {
  let rawMin = Number.POSITIVE_INFINITY
  let rawMax = Number.NEGATIVE_INFINITY
  let hasValue = false
  const include = (value: number) => {
    if (!Number.isFinite(value)) return
    hasValue = true
    if (value < rawMin) rawMin = value
    if (value > rawMax) rawMax = value
  }
  for (const pt of points) include(pt.total)
  if (simulatedPoints) {
    for (const pt of simulatedPoints) include(pt.total)
  }
  if (Number.isFinite(liquidityFloor) && liquidityFloor > 0) {
    include(liquidityFloor)
  }

  if (!hasValue) {
    return { minVal: -100_000, maxVal: 100_000 }
  }
  if (rawMax === rawMin) {
    const pad = Math.max(100_000, Math.abs(rawMax) * 0.1)
    return { minVal: rawMin - pad, maxVal: rawMax + pad }
  }
  const rawSpan = rawMax - rawMin
  return { minVal: rawMin - rawSpan * 0.12, maxVal: rawMax + rawSpan * 0.12 }
}

function clampProgress(t: number): number {
  if (!Number.isFinite(t)) return 0
  return Math.min(1, Math.max(0, t))
}

export function easeOutCubic(t: number): number {
  const progress = clampProgress(t)
  return 1 - (1 - progress) ** 3
}

/**
 * Day window of the horizon zoom at progress `t`. Interpolated in log space so
 * the apparent zoom speed stays constant, like a pinch gesture: equal time
 * slices multiply/divide the visible range, they do not add days.
 */
export function zoomWindowDays(fromDays: number, toDays: number, t: number): number {
  const from = Math.max(1, fromDays)
  const to = Math.max(1, toDays)
  const eased = easeOutCubic(t)
  return Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * eased)
}

/** Y axis range at progress `t` of the horizon zoom (same easing as the window). */
export function lerpChartRange(from: ChartRange, to: ChartRange, t: number): ChartRange {
  const eased = easeOutCubic(t)
  return {
    minVal: from.minVal + (to.minVal - from.minVal) * eased,
    maxVal: from.maxVal + (to.maxVal - from.maxVal) * eased,
  }
}

/**
 * Truncates a polyline at `rightX`, inserting the interpolated crossing point,
 * so a zoomed-in window never draws past the plot's right edge.
 */
export function clipCoordsToRight(coords: readonly ChartCoord[], rightX: number): ChartCoord[] {
  if (coords.length === 0) return []
  const visible: ChartCoord[] = []
  for (let i = 0; i < coords.length; i++) {
    const coord = coords[i]!
    if (coord.x <= rightX) {
      visible.push(coord)
      continue
    }
    const prev = visible[visible.length - 1]
    if (!prev) {
      return [{ x: rightX, y: coord.y }]
    }
    if (prev.x < rightX && coord.x > prev.x) {
      const ratio = (rightX - prev.x) / (coord.x - prev.x)
      visible.push({ x: rightX, y: prev.y + (coord.y - prev.y) * ratio })
    }
    break
  }
  return visible
}
