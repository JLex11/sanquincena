import { describe, expect, test } from 'bun:test'
import { isPointInExclusionFrame } from '../sidebarGestureExclusion'

describe('isPointInExclusionFrame', () => {
  const sliderFrame = { x: 32, y: 400, width: 320, height: 44 }

  test('matches points inside the control frame and vertical buffer', () => {
    expect(isPointInExclusionFrame(32, 400, sliderFrame)).toBe(true)
    expect(isPointInExclusionFrame(180, 422, sliderFrame)).toBe(true)
    expect(isPointInExclusionFrame(352, 444, sliderFrame)).toBe(true)
    expect(isPointInExclusionFrame(180, 394, sliderFrame)).toBe(true)
    expect(isPointInExclusionFrame(180, 450, sliderFrame)).toBe(true)
  })

  test('rejects points outside the frame or invalid geometry', () => {
    expect(isPointInExclusionFrame(20, 422, sliderFrame)).toBe(false)
    expect(isPointInExclusionFrame(180, 380, sliderFrame)).toBe(false)
    expect(isPointInExclusionFrame(180, 460, sliderFrame)).toBe(false)
    expect(isPointInExclusionFrame(100, 100, { x: 0, y: 0, width: 0, height: 44 })).toBe(false)
    expect(isPointInExclusionFrame(Number.NaN, 422, sliderFrame)).toBe(false)
  })
})
