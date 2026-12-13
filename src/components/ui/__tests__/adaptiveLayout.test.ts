import { describe, expect, test } from 'bun:test'
import { classifyLayout, validSize } from '../adaptiveLayout'

const clear = { top: 0, bottom: 0, left: 0, right: 0 }
function layout(width: number, height: number) {
  return classifyLayout({ width, height }, clear, true)
}
describe('Adaptive Android window', () => {
  for (const [w, h] of [
    [320, 640],
    [360, 800],
    [412, 915],
    [600, 960],
    [800, 1280],
    [1024, 1366],
  ] as const) {
    test(`${w} by ${h} in both orientations`, () => {
      expect(layout(w, h).adaptive).toBe(w >= 600)
      expect(layout(w, h).navigationMode).toBe(w < 600 ? 'bottom' : 'rail')
      expect(layout(h, w).navigationMode).toBe(h >= 1200 ? 'sidebar' : 'rail')
      expect(layout(h, w).headerMode).toBe(w < 480 ? 'compact' : 'expanded')
      expect(classifyLayout({ width: h, height: w }, clear, false)).toMatchObject({
        navigationMode: 'bottom',
        adaptive: false,
        formMode: 'sheet',
        supportsTwoPanes: false,
      })
    })
  }
  test('window and height boundaries', () => {
    expect(layout(599, 840).adaptive).toBe(false)
    expect(layout(600, 840).adaptive).toBe(true)
    expect(layout(839, 479).formMode).toBe('fullscreen')
    expect(layout(840, 480).formMode).toBe('centered')
    expect(layout(1199, 900).navigationWidth).toBe(72)
    expect(layout(1200, 900).navigationWidth).toBe(256)
    expect(layout(580, 350).navigationMode).toBe('rail')
  })
  test('system cutouts on either side, font size, pane minima', () => {
    for (const side of ['left', 'right']) {
      const safe = { ...clear, [side]: 32, top: 24, bottom: 16 }
      const size = { width: 856, height: 500 }
      expect(classifyLayout(size, safe, true)).toMatchObject({
        usableHeight: 460,
        contentWidth: 752,
        supportsTwoPanes: true,
      })
      expect(classifyLayout(size, safe, true, false, 1.3).supportsTwoPanes).toBe(false)
      expect(classifyLayout({ ...size, width: 855 }, safe, true).supportsTwoPanes).toBe(false)
    }
    expect(layout(743, 360).supportsColumns).toBe(false)
    expect(layout(744, 360).supportsColumns).toBe(true)
  })
  test('collapse frees space without affecting detached sheets', () => {
    const size = { width: 1280, height: 800 }
    expect(classifyLayout(size, clear, true, true).contentWidth).toBe(1208)
    expect(classifyLayout(size, clear, true, false, 1, false).contentWidth).toBe(1280)
  })
  test('do not commit invalid resize events', () => {
    for (const value of [0, -1, NaN, Infinity]) {
      expect(validSize({ width: value, height: 450 })).toBe(false)
      expect(validSize({ width: 450, height: value })).toBe(false)
    }
  })
})
