export const stops = { hoy: 0, plan: 1, plata: 2, asistente: 3 } as const
export type RiverTab = keyof typeof stops

// The four PNG strips share a 390 × 219 viewport. Only the reachable
// pixels are bundled, including the final crop for Asistente.
export const travel = { sky: 12, hills: 66, river: 320, palms: 390 } as const
export type Plane = keyof typeof travel

export function planeGeometry(plane: Plane, width: number) {
  const stride = (travel[plane] * width) / 390
  return { stride, width: width + stride * stops.asistente }
}

export function daylight(dark: boolean, hour: number) {
  return dark ? 'night' : hour < 15 ? 'morning' : 'sunset'
}

// The panorama follows the page. Offset the distant planes back towards
// the viewport, keeping the palms and the lower edge anchored to the list.
export function riverScroll(y: number, height: number) {
  const distance = height > 0 ? Math.max(0, y / height) : 0
  const progress = Math.min(1, distance / 2)
  return {
    depth: progress * (2 - progress),
    glow: Math.min(1, distance) * Math.max(0, Math.min(1, 2 - distance)),
  }
}

export function cameraPosition(from: number, to: number, fraction: number) {
  const u = Math.max(0, Math.min(1, fraction))
  return from + (to - from) * u * u * (3 - 2 * u)
}

// During an Android animation, translationX is the current rendered offset,
// even when system animation speed or a missed frame changes the timeline.
export function cameraFromLayer(stop: number, translation: number, stride: number) {
  if (stride <= 0 || !Number.isFinite(translation) || !Number.isFinite(stride)) return stop
  return Math.max(stops.hoy, Math.min(stops.asistente, stop - translation / stride))
}

/** Keep the horizon continuous without moving the rim past its visible edge. */
export function horizonShift(source: number, target: number, previous: number, cap: number) {
  if (!(source > 0 && target > 0)) return 0
  return Math.max(-cap, Math.min(cap, source + previous - target))
}

export function riverSwipe(tab: RiverTab, dx: number, dy: number) {
  if (Math.abs(dx) < 28 || Math.abs(dx) < Math.abs(dy) * 1.5) return
  const next = stops[tab] - Math.sign(dx)
  return next >= 0 && next <= stops.asistente ? next : undefined
}

/** A short flick can commit, but pulling back towards the origin cancels it. */
export function riverRelease(
  tab: RiverTab,
  width: number,
  dx: number,
  dy: number,
  velocityX: number,
) {
  const next = riverSwipe(tab, dx, dy)
  if (next === undefined || width <= 0) return
  const alongDrag = Math.sign(dx) * velocityX
  if (alongDrag < -width * 0.5) return
  if (Math.abs(dx) >= width * 0.2 || alongDrag >= width) return next
}
