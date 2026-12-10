import { describe, expect, test } from 'bun:test'
import { heroChartGeometry } from '../heroChartGeometry'

describe('heroChartGeometry', () => {
  test('returns null for short series, empty frames or plots', () => {
    expect(heroChartGeometry([], 300, 100, 20, 40)).toBeNull()
    expect(heroChartGeometry([10, 90], 300, 100, 20, 40)).toBeNull()
    expect(heroChartGeometry([0, 50, 100], 0, 100, 20, 40)).toBeNull()
    expect(heroChartGeometry([0, 50, 100], 300, 0, 20, 40)).toBeNull()
    expect(heroChartGeometry([0, 50, 100], 300, 100, 20, 0)).toBeNull()
    expect(heroChartGeometry([0, 50, 100], 300, 100, 100, 40)).toBeNull()
  })

  test('anchors the wave to plotTop/plotHeight and closes the fill to the bottom', () => {
    const geometry = heroChartGeometry([0, 50, 100], 300, 100, 20, 40)
    expect(geometry).not.toBeNull()
    // xPad=6 -> xs=[6,150,294]; yAt(0)=60, yAt(50)=40, yAt(100)=20.
    expect(geometry!.linePath.startsWith('M 6.0 60.0')).toBe(true)
    expect(geometry!.linePath).toContain('294.0 20.0')
    expect(geometry!.endPoint).toEqual({ x: 294, y: 20 })
    // Fill closes to the canvas bottom (100), not to the wave baseline (60).
    expect(geometry!.areaPath.endsWith('L 6.0 100.0 Z')).toBe(true)
    expect(geometry!.gridTop).toBe(0)
    expect(geometry!.plotTop).toBe(20)
  })

  test('smooths with cubic segments', () => {
    const geometry = heroChartGeometry([20, 80, 40, 90], 400, 120, 30, 60)
    expect(geometry!.linePath.match(/C/g)).toHaveLength(3)
    // xPad=6 -> last x=394; baseline closes at the canvas bottom (120).
    expect(geometry!.areaPath).toContain('394.0 120.0')
  })

  test('marks the last high point before the largest drop, with no bar', () => {
    const geometry = heroChartGeometry([100, 100, 0, 0], 480, 128, 36, 48)
    // xPad=6, step=156 -> marker at index 1, y=plotTop=36.
    expect(geometry!.marker!.x).toBeCloseTo(162, 1)
    expect(geometry!.marker!.y).toBeCloseTo(36, 1)
  })

  test('omits the marker when the series never drops', () => {
    const geometry = heroChartGeometry([0, 40, 40, 100], 300, 100, 20, 40)
    expect(geometry!.marker).toBeNull()
    expect(geometry!.gridXs).toHaveLength(4)
  })

  test('skips the grid line that would fall under the marker', () => {
    const values = [50, 50, 50, 50, 0, 0, 0, 0, 0]
    const geometry = heroChartGeometry(values, 480, 100, 28, 38)
    // Marker at index 3, x=181.5 — within 28px of the 0.375 column (180).
    expect(geometry!.marker!.x).toBeCloseTo(181.5, 1)
    expect(geometry!.gridXs).toEqual([60, 300, 420])
  })

  test('clamps out-of-range values into the plot', () => {
    const geometry = heroChartGeometry([-20, 50, 140], 300, 100, 20, 40)
    expect(geometry!.linePath.startsWith('M 6.0 60.0')).toBe(true)
    expect(geometry!.endPoint.y).toBe(20)
  })
})
