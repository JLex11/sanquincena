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
