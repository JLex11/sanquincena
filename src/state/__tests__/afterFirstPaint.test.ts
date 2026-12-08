import { afterEach, describe, expect, test } from 'bun:test'
import { afterFirstPaint } from '../afterFirstPaint'

type FrameCallback = Parameters<typeof requestAnimationFrame>[0]

const original = globalThis.requestAnimationFrame
const frames: FrameCallback[] = []

function captureFrames(): void {
  globalThis.requestAnimationFrame = ((callback: FrameCallback) => {
    frames.push(callback)
    return frames.length
  }) as typeof requestAnimationFrame
}

describe('afterFirstPaint', () => {
  afterEach(() => {
    globalThis.requestAnimationFrame = original
    frames.length = 0
  })

  test('waits two frames before running the task', () => {
    captureFrames()
    let runs = 0
    afterFirstPaint(() => {
      runs += 1
    })
    frames.shift()?.(0)
    expect(runs).toBe(0)
    frames.shift()?.(0)
    expect(runs).toBe(1)
  })

  test('does not run a cancelled task', () => {
    captureFrames()
    let runs = 0
    const cancel = afterFirstPaint(() => {
      runs += 1
    })
    cancel()
    while (frames.length > 0) frames.shift()?.(0)
    expect(runs).toBe(0)
  })
})
