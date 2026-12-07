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
