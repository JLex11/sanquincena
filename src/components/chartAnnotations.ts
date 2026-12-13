import { daysBetweenISO } from '../domain/format'
import type { ChartCoord } from './chartGeometry'

interface Marker {
  dateISO: string
  label: string
  tone?: 'danger' | 'neutral' | 'primary'
  base?: boolean
}

export interface ScenarioOverlay {
  markers: readonly Marker[]
  interval?: { startISO: string; endISO: string }
  capital?: boolean
}

interface LabelBox {
  left: number
  top: number
  width: number
  height: number
}

function overlaps(a: LabelBox, b: LabelBox): boolean {
  return (
    a.left < b.left + b.width + 3 &&
    a.left + a.width + 3 > b.left &&
    a.top < b.top + b.height + 3 &&
    a.top + a.height + 3 > b.top
  )
}

export function chartAnnotations(
  overlay: ScenarioOverlay,
  points: readonly { dateISO: string }[],
  base: readonly ChartCoord[],
  simulated: readonly ChartCoord[],
  width: number,
  height: number,
  reserved: readonly LabelBox[] = [],
) {
  const { interval } = overlay
  const positions = overlay.markers
    .flatMap((marker) => {
      const index = points.findIndex((p) => p.dateISO === marker.dateISO)
      const point = (marker.base ? base : simulated)[index]
      return point ? [{ ...marker, ...point, index }] : []
    })
    .sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'))

  const occupied = [
    ...reserved,
    ...positions.map(({ x, y }) => ({
      left: x - 5,
      top: y - 5,
      width: 10,
      height: 10,
    })),
  ]
  let band: { x: number; width: number } | undefined
  let duration: { box: LabelBox; label: string } | undefined
  if (interval) {
    const start = points.findIndex((p) => p.dateISO >= interval.startISO)
    const end = points.findIndex((p) => p.dateISO >= interval.endISO)
    const first = base[start]
    const last = end === -1 ? base.at(-1) : base[end]
    if (first && last && last.x > first.x) {
      band = { x: first.x, width: last.x - first.x }
      if (band.width >= 96 && end !== -1 && points[start]?.dateISO === interval.startISO) {
        const box = { left: first.x + (band.width - 74) / 2, top: 0, width: 74, height: 22 }
        if (!occupied.some((o) => overlaps(box, o))) {
          duration = { box, label: `+${daysBetweenISO(interval.startISO, interval.endISO)} días` }
          occupied.push(box)
        }
      }
    }
  }
  const markers: ((typeof positions)[number] & { box: LabelBox })[] = []
  for (const p of positions) {
    if (markers.length === 3) break
    if (markers.some((m) => Math.abs(m.x - p.x) < 8 && Math.abs(m.y - p.y) < 8)) continue
    const w = Math.min(width, 16 + p.label.length * 7)
    const left = Math.max(0, Math.min(width - w, p.x - w / 2))
    const box = [p.y - 34, p.y + 10, p.y - 62, p.y + 38]
      .map((top) => ({
        left,
        top,
        width: w,
        height: 24,
      }))
      .find(
        (b) => b.top >= 0 && b.top + b.height <= height && !occupied.some((o) => overlaps(b, o)),
      )
    if (!box) continue
    occupied.push(box)
    markers.push({ ...p, box })
  }

  return { markers, band, duration }
}
