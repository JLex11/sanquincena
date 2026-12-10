export interface HeroChartPoint {
  readonly x: number
  readonly y: number
}

export interface HeroChartGeometry {
  /** Smoothed wave (Catmull-Rom to Bezier), ready for a stroked Path. */
  readonly linePath: string
  /** Line path closed down to the canvas bottom (the card's bottom edge). */
  readonly areaPath: string
  /** X positions of the faint vertical grid lines (marker column skipped). */
  readonly gridXs: readonly number[]
  /** Y where grid lines start (just above the highest possible wave point). */
  readonly gridTop: number
  /** Y of the highest wave point (value 100) inside the canvas. */
  readonly plotTop: number
  /** Highest point just before the largest daily drop; null when nothing drops. */
  readonly marker: HeroChartPoint | null
  readonly endPoint: HeroChartPoint
}

const GRID_FRACTIONS = [0.125, 0.375, 0.625, 0.875] as const
/** The Kotlin widget bitmap is 480px wide and skips grid within 28px of the marker. */
const GRID_SKIP_REF_WIDTH = 480
const GRID_SKIP_REF_PX = 28

function fmt(value: number): string {
  return value.toFixed(1)
}

/**
 * Geometry for the decorative wave behind the Hoy hero card, mirroring the
 * home-screen widget bitmap: same Catmull-Rom smoothing, same grid and
 * marker rule (last high point before the largest day-to-day drop), but no
 * bar down to the baseline — in the app the marker is a single dot, and it
 * is omitted entirely when the series never drops.
 *
 * Unlike the widget bitmap, this canvas spans the whole card: the caller
 * passes plotTop/plotHeight (dp from the card top, derived from the card
 * padding plus title/amount typography) so the wave stays behind the amount
 * while the fill closes to the card bottom edge — no floating band ending
 * mid-card. Horizontal pad is tiny (2-6dp): the chart bleeds almost to the
 * card edges, while the card's own padding belongs to the text content only.
 */
export function heroChartGeometry(
  values: readonly number[],
  width: number,
  height: number,
  plotTop: number,
  plotHeight: number,
): HeroChartGeometry | null {
  if (
    values.length < 3 ||
    !(width > 0) ||
    !(height > 0) ||
    !(plotHeight > 0) ||
    !(plotTop >= 0) ||
    plotTop >= height
  )
    return null
  const n = values.length
  const xPad = Math.max(2, Math.min(6, width * 0.02))
  const clampValue = (value: number): number =>
    Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  const xs = values.map((_, i) => xPad + (i / (n - 1)) * (width - 2 * xPad))
  const ys = values.map(
    (value) => plotTop + (1 - clampValue(value) / 100) * plotHeight,
  )

  let linePath = `M ${fmt(xs[0]!)} ${fmt(ys[0]!)}`
  for (let i = 0; i < n - 1; i += 1) {
    const p0x = xs[Math.max(0, i - 1)]!
    const p0y = ys[Math.max(0, i - 1)]!
    const p3x = xs[Math.min(n - 1, i + 2)]!
    const p3y = ys[Math.min(n - 1, i + 2)]!
    linePath += ` C ${fmt(xs[i]! + (xs[i + 1]! - p0x) / 6)} ${fmt(ys[i]! + (ys[i + 1]! - p0y) / 6)}, ${fmt(xs[i + 1]! - (p3x - xs[i]!) / 6)} ${fmt(ys[i + 1]! - (p3y - ys[i]!) / 6)}, ${fmt(xs[i + 1]!)} ${fmt(ys[i + 1]!)}`
  }
  const areaPath = `${linePath} L ${fmt(xs[n - 1]!)} ${fmt(height)} L ${fmt(xs[0]!)} ${fmt(height)} Z`

  let markerIndex: number | null = null
  let maxDrop = 0
  for (let i = 1; i < n; i += 1) {
    const drop = clampValue(values[i - 1]!) - clampValue(values[i]!)
    if (drop > maxDrop) {
      maxDrop = drop
      markerIndex = i - 1
    }
  }
  const marker =
    markerIndex === null ? null : { x: xs[markerIndex]!, y: ys[markerIndex]! }

  const gridSkipPx = (GRID_SKIP_REF_PX / GRID_SKIP_REF_WIDTH) * width
  const gridXs = GRID_FRACTIONS.map((fraction) => fraction * width).filter(
    (gx) => marker === null || Math.abs(gx - marker.x) >= gridSkipPx,
  )

  return {
    linePath,
    areaPath,
    gridXs,
    gridTop: Math.max(0, plotTop - plotHeight / 2),
    plotTop,
    marker,
    endPoint: { x: xs[n - 1]!, y: ys[n - 1]! },
  }
}
