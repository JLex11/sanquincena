import type { DailyProjectionPoint } from '../domain/types'

// A fast sweep can skip the minimum or an entire low-balance interval.
export function crossesLandmark(
  points: readonly Pick<DailyProjectionPoint, 'dateISO' | 'belowFloor'>[],
  previous: number,
  next: number,
  minimumIndex?: number,
) {
  if (previous === next || !points[previous] || !points[next]) return false
  if (
    minimumIndex !== undefined &&
    previous !== minimumIndex &&
    (previous - minimumIndex) * (next - minimumIndex) <= 0
  )
    return true
  const first = Math.min(previous, next)
  const last = Math.max(previous, next)
  if (points[first]!.dateISO.slice(0, 7) !== points[last]!.dateISO.slice(0, 7)) return true
  for (let i = first + 1; i <= last; i++) {
    if (points[i]!.belowFloor !== points[i - 1]!.belowFloor) return true
  }
  return false
}

/** Equal-width columns, including the two outer half-columns. */
export function columnIndexAt(x: number, width: number, count: number) {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0 || count < 1) return null
  return Math.min(count - 1, Math.max(0, Math.floor((x * count) / width)))
}

/**
 * Maps one of the fixed tap strips to a plotted point.
 *
 * The first two strips both target today: the first strip is only ~6% of the
 * width, so a natural tap at the left edge often lands on the second one. The
 * remaining strips spread across the horizon.
 */
export function chartStripIndex(stripIndex: number, count: number, stripCount: number): number {
  if (count <= 1) return 0
  const safeStripCount = Math.max(2, Math.trunc(stripCount))
  if (safeStripCount <= 2) return 0
  const safeStrip = Math.max(0, Math.min(safeStripCount - 1, Math.trunc(stripIndex)))
  return Math.round((Math.max(0, safeStrip - 1) / (safeStripCount - 2)) * (count - 1))
}

/** Keep every tap target, but expose each day only once, preferring its annotated strip. */
export function chartStripTargets(
  pointCount: number,
  stripCount: number,
  markerAt: (strip: number) => { index: number; label: string } | undefined,
  plot?: { width: number; padding: number },
) {
  const owner = new Map<number, number>()
  const targets = Array.from({ length: stripCount }, (_, strip) => {
    const marker = markerAt(strip)
    // In Plan the minimum has its own target. Align other interior taps with the drag axis.
    const index =
      marker?.index ??
      (plot && strip > 0 && strip < stripCount - 1
        ? chartScrubIndex(
            ((strip + 0.5) * plot.width) / stripCount,
            plot.padding,
            plot.width - 2 * plot.padding,
            pointCount,
          )
        : chartStripIndex(strip, pointCount, stripCount))
    if (index < pointCount && (marker || !owner.has(index))) owner.set(index, strip)
    return { index, annotation: marker?.label }
  })
  return targets.map((target, strip) => ({
    ...target,
    accessible: owner.get(target.index) === strip,
  }))
}

/** Maps a touch in chart-local coordinates to the nearest plotted point. */
export function chartScrubIndex(
  x: number,
  padding: number,
  plotWidth: number,
  count: number,
): number {
  if (count <= 1) return 0
  const fraction = Math.max(0, Math.min(1, (x - padding) / Math.max(1, plotWidth)))
  return Math.round(fraction * (count - 1))
}
