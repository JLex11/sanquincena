import { describe, expect, test } from 'bun:test'
import { debtCardContourLines } from '../debtCardContour'

/** Parses an SVG-style path into (x, y) pairs, dropping the M/L commands. */
function pathPoints(path: string): number[][] {
  const numbers = path.match(/-?\d+(?:\.\d+)?/g) ?? []
  const points: number[][] = []
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    points.push([Number(numbers[i]), Number(numbers[i + 1])])
  }
  return points
}

describe('debtCardContourLines', () => {
  test('is deterministic for the same size', () => {
    const first = debtCardContourLines(360, 252)
    const second = debtCardContourLines(360, 252)
    expect(second).toEqual(first)
  })

  test('returns no lines for zero or negative sizes', () => {
    expect(debtCardContourLines(0, 252)).toEqual([])
    expect(debtCardContourLines(360, 0)).toEqual([])
    expect(debtCardContourLines(0, 0)).toEqual([])
    expect(debtCardContourLines(-10, 252)).toEqual([])
    expect(debtCardContourLines(360, -5)).toEqual([])
  })

  test('returns at least 12 non-empty lines for a typical card size', () => {
    const lines = debtCardContourLines(360, 252)
    expect(lines.length).toBeGreaterThanOrEqual(12)
    for (const line of lines) {
      expect(line.path.trim().length).toBeGreaterThan(0)
      expect(pathPoints(line.path).length).toBeGreaterThanOrEqual(2)
    }
  })

  test('keeps every coordinate within the card bounds (small margin)', () => {
    const width = 360
    const height = 252
    for (const line of debtCardContourLines(width, height)) {
      for (const [x, y] of pathPoints(line.path)) {
        expect(x).toBeGreaterThanOrEqual(-10)
        expect(x).toBeLessThanOrEqual(width + 10)
        expect(y).toBeGreaterThanOrEqual(-10)
        expect(y).toBeLessThanOrEqual(height + 10)
      }
    }
  })

  test('ramps opacities inside a subtle (0, 0.25] band', () => {
    const lines = debtCardContourLines(360, 252)
    for (const line of lines) {
      expect(line.opacity).toBeGreaterThan(0)
      expect(line.opacity).toBeLessThanOrEqual(0.25)
    }
    const opacities = lines.map((line) => line.opacity)
    expect(Math.min(...opacities)).toBeGreaterThanOrEqual(0.04)
    expect(Math.max(...opacities)).toBeLessThanOrEqual(0.2)
  })

  test('also produces lines for the compact card size', () => {
    const width = 360
    const height = 176
    const lines = debtCardContourLines(width, height)
    expect(lines.length).toBeGreaterThanOrEqual(12)
    for (const line of lines) {
      for (const [x, y] of pathPoints(line.path)) {
        expect(x).toBeGreaterThanOrEqual(-10)
        expect(x).toBeLessThanOrEqual(width + 10)
        expect(y).toBeGreaterThanOrEqual(-10)
        expect(y).toBeLessThanOrEqual(height + 10)
      }
    }
  })
})
