import { describe, expect, test } from 'bun:test'
import { sliderAmount, sliderMaximum, THUMB_SIZE } from '../scenarioSlider'

describe('scenario amount slider', () => {
  test('an exact typed amount above the recommendation expands the track', () => {
    const max = sliderMaximum(1_320_037, 900_000)
    expect(max).toBe(1_320_037)
    expect(sliderAmount(340, 340, max)).toBe(max)
    expect(sliderAmount(170, 340, max)).toBe(660_000)
    expect(sliderAmount(100, 340, max)).toBe(370_000)
  })

  test('the thumb center can reach both endpoints without leaving the track', () => {
    expect(sliderAmount(THUMB_SIZE / 2, 300, 500_000)).toBe(0)
    expect(sliderAmount(300 - THUMB_SIZE / 2, 300, 500_000)).toBe(500_000)
    expect(sliderAmount(-50, 300, 500_000)).toBe(0)
    expect(sliderAmount(450, 300, 500_000)).toBe(500_000)
    expect(sliderAmount(150, 300, 50)).toBe(25)
  })

  test('ignores unusable touch geometry and respects the COP field limit', () => {
    expect(sliderAmount(5, 0, 50)).toBeNull()
    expect(sliderAmount(Number.NaN, 340, 50)).toBeNull()
    expect(sliderMaximum(0, 0)).toBe(1)
    expect(sliderMaximum(0, 1e12)).toBe(999_999_999_999)
  })
})
