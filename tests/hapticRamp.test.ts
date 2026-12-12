import { describe, expect, test } from 'bun:test'
import {
  SIDEBAR_COMMIT_PROGRESS,
  SIDEBAR_DRAG_GAIN,
  SIDEBAR_OPEN_DRAG_GAIN,
  sidebarCloseRampProgress,
  sidebarCloseRampTuning,
  sidebarOpenRampProgress,
  sidebarOpenRampTuning,
} from '../src/components/ui/sidebarGesture'
import { createHapticRamp, HAPTIC_RAMP_DETENT, HAPTIC_RAMP_STEPS } from '../src/native/hapticRamp'
import type { HapticImpact } from '../src/native/haptics'

/**
 * Arbitrary threshold for the unit math; the sidebar normalizes its input to
 * 1 at the commit point and covers that mapping in its own suite
 * (src/components/ui/__tests__/sidebarGesture.test.ts).
 */
const THRESHOLD = 0.35
/** `createHapticRamp` default, in progress/threshold units (see `update`). */
const HYSTERESIS = 0.03
/** Progress values inside each band: `at × threshold` for 0.55/0.72/0.86/0.96. */
const BAND_SAMPLES = [0.2, 0.26, 0.31, 0.34]

function makeRamp() {
  const emitted: HapticImpact[] = []
  const ramp = createHapticRamp({
    threshold: THRESHOLD,
    emit: (kind) => emitted.push(kind),
  })
  return { ramp, emitted }
}

describe('haptic ramp bands', () => {
  test('pins the rising band contract as fractions of the threshold', () => {
    expect(HAPTIC_RAMP_STEPS.map((step) => [step.at, step.kind])).toEqual([
      [0.55, 'soft'],
      [0.72, 'soft'],
      [0.86, 'light'],
      [0.96, 'medium'],
    ])
    expect(HAPTIC_RAMP_DETENT).toBe('rigid')
  })

  test('stays silent below the first band', () => {
    const { ramp, emitted } = makeRamp()
    ramp.update(0)
    ramp.update(0.1)
    // 0.19 / 0.35 = 0.543, still under the first band at 0.55.
    ramp.update(0.19)
    expect(emitted).toEqual([])
  })

  test('emits exactly one tick per band while the drag advances slowly', () => {
    const { ramp, emitted } = makeRamp()
    const kinds = HAPTIC_RAMP_STEPS.map((step) => step.kind)
    BAND_SAMPLES.forEach((progress, index) => {
      ramp.update(progress)
      expect(emitted).toEqual(kinds.slice(0, index + 1))
      // Resting on the same sample must never repeat the tick.
      ramp.update(progress)
      expect(emitted).toHaveLength(index + 1)
    })
  })

  test('a fast jump emits only the highest band it crossed', () => {
    const { ramp, emitted } = makeRamp()
    ramp.update(0)
    // 0.34 / 0.35 = 0.971: crosses all four bands, stops short of the detent.
    ramp.update(0.34)
    expect(emitted).toEqual(['medium'])
    ramp.update(0.34)
    expect(emitted).toEqual(['medium'])
  })

  test('the detent wins a frame that also crosses the top band', () => {
    const direct = makeRamp()
    direct.ramp.update(THRESHOLD)
    // A fling that lands straight on the commit point must not queue the
    // medium tick and the detent back to back: the second vibration would
    // supersede the first and smear the stop.
    expect(direct.emitted).toEqual(['rigid'])

    // Steps crossed on earlier frames still sound; only the same frame is
    // collapsed.
    const gradual = makeRamp()
    gradual.ramp.update(0.34)
    gradual.ramp.update(THRESHOLD)
    expect(gradual.emitted).toEqual(['medium', 'rigid'])
  })
})

describe('haptic ramp detent', () => {
  test('fires once at the threshold and re-arms only below the hysteresis', () => {
    const { ramp, emitted } = makeRamp()
    ramp.update(0.34)
    expect(emitted).toEqual(['medium'])

    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['medium', 'rigid'])
    expect(ramp.didDetent()).toBe(true)

    // Above the threshold it stays latched, however far the drag goes.
    ramp.update(0.4)
    ramp.update(0.5)
    expect(emitted).toEqual(['medium', 'rigid'])

    // Half a hysteresis below 1.0 (0.985) is still latched...
    ramp.update(THRESHOLD * (1 - HYSTERESIS / 2))
    expect(ramp.didDetent()).toBe(true)
    expect(emitted).toEqual(['medium', 'rigid'])

    // ...but 0.943 is clearly below `1 - hysteresis` (0.97), so it re-arms.
    ramp.update(0.33)
    expect(ramp.didDetent()).toBe(false)

    ramp.update(0.36)
    expect(emitted).toEqual(['medium', 'rigid', 'rigid'])
    expect(ramp.didDetent()).toBe(true)
  })

  test('didDetent reflects the latched state at every stage', () => {
    const { ramp } = makeRamp()
    expect(ramp.didDetent()).toBe(false)
    ramp.update(0.34)
    expect(ramp.didDetent()).toBe(false)
    ramp.update(THRESHOLD)
    expect(ramp.didDetent()).toBe(true)
    ramp.update(0.5)
    expect(ramp.didDetent()).toBe(true)
    ramp.update(0.33)
    expect(ramp.didDetent()).toBe(false)
  })
})

describe('haptic ramp retreat', () => {
  test('retreating disarms silently and re-advancing ticks the band again', () => {
    const { ramp, emitted } = makeRamp()
    ramp.update(0.2)
    ramp.update(0.26)
    expect(emitted).toEqual(['soft', 'soft'])

    // 0.714 is inside the hysteresis of the 0.72 band: the level is kept, so
    // a finger resting on the edge stays quiet in both directions.
    ramp.update(0.25)
    expect(emitted).toEqual(['soft', 'soft'])
    ramp.update(0.26)
    expect(emitted).toEqual(['soft', 'soft'])

    // 0.657 is clear of it: the band disarms without a tick.
    ramp.update(0.23)
    expect(emitted).toEqual(['soft', 'soft'])

    // Re-advancing one band emits its kind again.
    ramp.update(0.26)
    expect(emitted).toEqual(['soft', 'soft', 'soft'])
  })

  test('reset re-arms every band and the detent', () => {
    const { ramp, emitted } = makeRamp()
    for (const progress of [...BAND_SAMPLES, THRESHOLD]) ramp.update(progress)
    expect(emitted).toEqual(['soft', 'soft', 'light', 'medium', 'rigid'])

    ramp.reset()
    expect(ramp.didDetent()).toBe(false)

    ramp.update(0.2)
    expect(emitted).toEqual(['soft', 'soft', 'light', 'medium', 'rigid', 'soft'])

    // From level 1 a jump to the threshold lands only the detent for that
    // frame (bands crossed in the same frame stay silent).
    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['soft', 'soft', 'light', 'medium', 'rigid', 'soft', 'rigid'])
    expect(ramp.didDetent()).toBe(true)
  })
})

describe('haptic ramp tuning', () => {
  test('reset tuning drops bands closer than the gap to each other or the detent', () => {
    const { ramp, emitted } = makeRamp()
    // 0.2 leaves only the first band: 0.72 is 0.17 from it, and 0.86 sits
    // 0.14 below the detent, both under the minimum gap.
    ramp.reset({ minGap: 0.2 })
    for (const progress of BAND_SAMPLES) ramp.update(progress)
    expect(emitted).toEqual(['soft'])
    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['soft', 'rigid'])
  })

  test('a gap wider than the remaining approach leaves only the detent', () => {
    const { ramp, emitted } = makeRamp()
    ramp.reset({ minGap: 0.5 })
    for (const progress of BAND_SAMPLES) ramp.update(progress)
    expect(emitted).toEqual([])
    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['rigid'])
  })

  test('reset without tuning restores the full ladder', () => {
    const { ramp, emitted } = makeRamp()
    ramp.reset({ minGap: 0.5 })
    ramp.update(0.2)
    expect(emitted).toEqual([])

    ramp.reset()
    for (const progress of BAND_SAMPLES) ramp.update(progress)
    expect(emitted).toEqual(['soft', 'soft', 'light', 'medium'])
  })

  test('reset tuning sets the rearm hysteresis in the same units', () => {
    const { ramp, emitted } = makeRamp()
    ramp.reset({ hysteresis: 0.2 })
    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['rigid'])

    // 0.85 is still inside the 0.2 window below the commit point.
    ramp.update(THRESHOLD * 0.85)
    expect(ramp.didDetent()).toBe(true)

    // 0.75 is clear of it: the detent re-arms without a tick.
    ramp.update(THRESHOLD * 0.75)
    expect(ramp.didDetent()).toBe(false)
    ramp.update(THRESHOLD)
    expect(emitted).toEqual(['rigid', 'rigid'])
  })
})

describe('sidebar ramp composition', () => {
  const WIDTH = 400
  const openCommit = (start: number) =>
    (SIDEBAR_COMMIT_PROGRESS * Math.max(WIDTH - Math.min(start, WIDTH * 0.7), 1)) /
    SIDEBAR_OPEN_DRAG_GAIN

  test('a mid-screen grab drops to the ticks the travel allows', () => {
    const emitted: HapticImpact[] = []
    const ramp = createHapticRamp({ threshold: 1, emit: (kind) => emitted.push(kind) })
    ramp.reset(sidebarOpenRampTuning(350, WIDTH))
    const commit = openCommit(350)

    ramp.update(sidebarOpenRampProgress(0, 350, WIDTH))
    expect(emitted).toEqual([])
    for (let t = 1; t < commit; t += 1) {
      ramp.update(sidebarOpenRampProgress(t, 350, WIDTH))
    }
    // 42 pt of travel (1:1 with the finger) holds two ticks, each at least
    // 6 pt before the detent.
    expect(emitted).toEqual(['soft', 'soft'])
    ramp.update(sidebarOpenRampProgress(commit, 350, WIDTH))
    expect(emitted).toEqual(['soft', 'soft', 'rigid'])
  })

  test('an edge grab keeps the three-tick ladder the window allows', () => {
    const emitted: HapticImpact[] = []
    const ramp = createHapticRamp({ threshold: 1, emit: (kind) => emitted.push(kind) })
    ramp.reset(sidebarOpenRampTuning(20, WIDTH))
    const commit = openCommit(20)

    for (let t = 1; t < commit; t += 1) {
      ramp.update(sidebarOpenRampProgress(t, 20, WIDTH))
    }
    // The 0.96 band sits 3.8 pt before the detent and is trimmed; the other
    // three keep 6+ pt between them and the detent.
    expect(emitted).toEqual(['soft', 'soft', 'light'])
    ramp.update(sidebarOpenRampProgress(commit, 20, WIDTH))
    expect(emitted).toEqual(['soft', 'soft', 'light', 'rigid'])
  })

  test('a mid-screen close keeps two ticks and drops the ones near the detent', () => {
    const START = 160
    const commit = (SIDEBAR_COMMIT_PROGRESS * START) / SIDEBAR_DRAG_GAIN
    const emitted: HapticImpact[] = []
    const ramp = createHapticRamp({ threshold: 1, emit: (kind) => emitted.push(kind) })
    ramp.reset(sidebarCloseRampTuning(START, WIDTH))

    for (let t = -1; t > -commit; t -= 1) {
      ramp.update(sidebarCloseRampProgress(t, START, WIDTH))
    }
    // 0.86 sits 0.14 below 0.72 (under the 0.145 gap) and 0.96 is trimmed
    // against the detent; the two shortest-spaced bands never sound.
    expect(emitted).toEqual(['soft', 'soft'])
    ramp.update(sidebarCloseRampProgress(-commit, START, WIDTH))
    expect(emitted).toEqual(['soft', 'soft', 'rigid'])
  })
})
