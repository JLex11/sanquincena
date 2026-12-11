/**
 * Canonical contour geometry for the generated backdrop assets
 * (scripts/generate-debt-card-assets.ts bakes these paths into the
 * per-preset WebP files). The runtime no longer draws them.
 */
export interface DebtCardContourLine {
  path: string
  opacity: number
}

const LINE_COUNT = 16
const SAMPLES = 72
const MIN_OPACITY = 0.05
const MAX_OPACITY = 0.18

interface Point {
  x: number
  y: number
}

/**
 * Topographic contour lines flowing around a hill anchored at the
 * bottom-right corner: concentric arcs (centered just past the corner)
 * whose radius is rippled per ring, so the lines read as terrain relief
 * concentrated in the right/bottom of the card instead of perfect circles.
 * Lines are returned outermost-first with opacity ramping 0.05 -> 0.18, so
 * the innermost ring around the hill is the most visible. Pure and
 * deterministic: the same size always yields the same paths.
 */
export function debtCardContourLines(width: number, height: number): DebtCardContourLine[] {
  if (!(width > 0) || !(height > 0)) return []

  const cx = width * 0.99
  const cy = height * 1.03
  const maxRadius = Math.hypot(cx, cy) * 0.94
  const minRadius = Math.max(10, Math.min(width, height) * 0.07)
  const lines: DebtCardContourLine[] = []

  for (let i = 0; i < LINE_COUNT; i++) {
    const t = i / (LINE_COUNT - 1)
    const radius = maxRadius - t * (maxRadius - minRadius)

    // Absolute ripple (dp), faded in for the smallest rings so neighbouring
    // rings never cross: phase advances per ring, giving each line its own
    // wobble while the family still reads as one hill.
    const rippleScale = Math.min(1, radius / 140)
    const ripple = (theta: number): number =>
      rippleScale *
      (4.5 * Math.sin(3 * theta + i * 0.9) +
        2.5 * Math.sin(9 * theta - i * 0.6) +
        1.2 * Math.sin(15 * theta + i * 1.7))

    // Walk the quarter arc facing the card interior (left/up from the hill
    // center) and keep the longest contiguous run inside the bounds; large
    // rings clip through the top/left edges as a single crossing segment.
    let run: Point[] = []
    let best: Point[] = []
    for (let s = 0; s <= SAMPLES; s++) {
      const theta = Math.PI + (s / SAMPLES) * (Math.PI / 2)
      const r = radius + ripple(theta)
      const x = cx + r * Math.cos(theta)
      const y = cy + r * Math.sin(theta)
      if (x >= 0 && x <= width && y >= 0 && y <= height) {
        run.push({ x, y })
      } else {
        if (run.length > best.length) best = run
        run = []
      }
    }
    if (run.length > best.length) best = run
    if (best.length < 2) continue

    const path = best
      .map((p, j) => `${j === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ')
    lines.push({ path, opacity: MIN_OPACITY + t * (MAX_OPACITY - MIN_OPACITY) })
  }

  return lines
}
