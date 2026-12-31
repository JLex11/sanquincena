import { describe, expect, test } from 'bun:test'
import {
  cameraFromLayer,
  cameraPosition,
  daylight,
  horizonShift,
  type Plane,
  planeGeometry,
  riverRelease,
  riverScroll,
  riverSwipe,
  stops,
} from '../magdalenaScene'

describe('Magdalena', () => {
  test('vertical depth follows scroll distance and gives pull-to-expand the top edge', () => {
    expect(riverScroll(-45, 200)).toEqual({ depth: 0, glow: 0 })
    expect(riverScroll(10, 0)).toEqual({ depth: 0, glow: 0 })
    expect(riverScroll(0, 200)).toEqual({ depth: 0, glow: 0 })
    const peak = riverScroll(200, 200)
    expect(peak).toEqual({ depth: 0.75, glow: 1 })
    expect(riverScroll(160, 160)).toEqual(peak)
    expect(riverScroll(400, 200)).toEqual({ depth: 1, glow: 0 })
    expect(riverScroll(2000, 200)).toEqual(riverScroll(400, 200))
  })

  test('the header reflection fades on both sides of the horizon', () => {
    for (const height of [128, 200, 290]) {
      for (let y = 0; y < height; y++) {
        const before = riverScroll(y, height)
        const after = riverScroll(2 * height - y, height)
        expect(before.glow).toBeCloseTo(after.glow)
        expect(before.depth).toBeLessThan(after.depth)
        expect(before.depth).toBeLessThan(riverScroll(y + 1, height).depth)
      }
    }
  })

  test('each native strip covers the viewport all the way to the last stop', () => {
    const pixels: Record<Plane, number> = { sky: 852, hills: 1176, river: 2700, palms: 3120 }
    for (const width of [320, 390, 411.5, 599]) {
      for (const plane of Object.keys(pixels) as Plane[]) {
        const strip = planeGeometry(plane, width)
        expect(strip.width).toBeCloseTo((width * pixels[plane]) / 780)
        for (const index of Object.values(stops)) {
          expect(strip.width - strip.stride * index).toBeGreaterThanOrEqual(width - 1e-6)
        }
      }
    }
  })

  test('interrupted jumps return from the current position without overshooting', () => {
    const p = cameraPosition(0, 3, 0.5)
    expect(p).toBe(1.5)
    expect(cameraPosition(p, 0, -0.1)).toBe(p)
    expect(cameraPosition(p, 0, 0.5)).toBe(0.75)
    expect(cameraPosition(p, 0, 1.1)).toBe(0)
  })

  test('an interrupted native pass keeps all four planes aligned in either direction', () => {
    for (const width of [320, 390, 411.5, 599]) {
      for (const stop of Object.values(stops)) {
        for (const position of [0, 0.37, 1.8, 2.91, 3]) {
          const stride = planeGeometry('palms', width).stride
          const captured = cameraFromLayer(stop, (stop - position) * stride, stride)
          for (const plane of ['sky', 'hills', 'river', 'palms'] as const) {
            const step = planeGeometry(plane, width).stride
            const next = stop === 0 ? 3 : 0
            expect(-next * step + (next - captured) * step).toBeCloseTo(-position * step)
          }
        }
      }
    }
    expect(cameraFromLayer(2, 30, 0)).toBe(2)
    expect(cameraFromLayer(2, NaN, 390)).toBe(2)
    expect(cameraFromLayer(0, 0.01, 390)).toBe(0)
    expect(cameraFromLayer(3, -0.01, 390)).toBe(3)
  })

  test('the horizon keeps its height on reversal and stays inside the rim', () => {
    expect(horizonShift(430, 410, 0, 32)).toBe(20)
    expect(horizonShift(410, 430, 12, 32)).toBe(-8)
    expect(horizonShift(430, 440, -8, 32)).toBe(-18)
    expect(horizonShift(440, 300, 0, 32)).toBe(32)
    expect(horizonShift(300, 440, 0, 32)).toBe(-32)
    expect(horizonShift(0, 440, 0, 32)).toBe(0)
    expect(horizonShift(440, 0, 0, 32)).toBe(0)
  })

  test('foreground follows a drag from the current pose, even during a return', () => {
    const width = 420
    const held = cameraFromLayer(stops.hoy, -168, width)
    expect(held).toBeCloseTo(0.4)
    expect(cameraFromLayer(held, 84, width)).toBeCloseTo(0.2)
    expect(cameraFromLayer(held, 0, width)).toBe(held)
    expect(cameraFromLayer(0, 70, width)).toBe(0)
    expect(cameraFromLayer(3, -70, width)).toBe(3)
    for (const plane of ['sky', 'hills', 'river', 'palms'] as const) {
      const { stride } = planeGeometry(plane, width)
      expect(-held * stride).toBeCloseTo(-stride + (1 - held) * stride)
    }
  })

  test('release respects a reversal, a short flick and the screen edges', () => {
    expect(riverRelease('hoy', 400, -65, 2, 0)).toBeUndefined()
    expect(riverRelease('hoy', 400, -180, 0, 350)).toBeUndefined()
    expect(riverRelease('hoy', 400, -90, 0, 0)).toBe(stops.plan)
    expect(riverRelease('plata', 400, -42, 1, -580)).toBe(stops.asistente)
    expect(riverRelease('asistente', 400, 120, 1, 0)).toBe(stops.plata)
    expect(riverRelease('plan', 400, 90, 140, 900)).toBeUndefined()
    expect(riverRelease('hoy', 400, 180, 0, 500)).toBeUndefined()
    expect(riverRelease('asistente', 400, -180, 0, -500)).toBeUndefined()
  })

  test('only deliberate horizontal gestures change the tab', () => {
    expect(riverSwipe('hoy', -90, 11)).toBe(stops.plan)
    expect(riverSwipe('plata', 80, -12)).toBe(stops.plan)
    expect(riverSwipe('hoy', 80, 1)).toBeUndefined()
    expect(riverSwipe('asistente', -80, 1)).toBeUndefined()
    expect(riverSwipe('plan', 27, 0)).toBeUndefined()
    expect(riverSwipe('plan', -45, 80)).toBeUndefined()
  })

  test('the dark theme always uses moonlight', () => {
    expect(daylight(true, 8)).toBe('night')
    expect(daylight(true, 17)).toBe('night')
    expect(daylight(false, 14)).toBe('morning')
    expect(daylight(false, 15)).toBe('sunset')
  })
})
