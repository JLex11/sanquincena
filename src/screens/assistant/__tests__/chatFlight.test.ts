import { describe, expect, test } from 'bun:test'
import { flightOffset } from '../components/chatLayout'

const PREVIEW = { x: 16, y: 520 }
const SIZE = { width: 358, height: 74 }

describe('flightOffset', () => {
  test('starts the receipt where the preview card was', () => {
    expect(flightOffset(PREVIEW, { x: 16, y: 180, ...SIZE })).toEqual({ x: 0, y: 340 })
  })

  test('keeps the horizontal correction when the margins differ', () => {
    expect(flightOffset(PREVIEW, { x: 24, y: 180, ...SIZE })).toEqual({ x: -8, y: 340 })
  })

  test('waits for layout instead of jumping when the row has no frame yet', () => {
    expect(flightOffset(PREVIEW, { x: 0, y: 0, width: 0, height: 0 })).toBeNull()
  })
})
