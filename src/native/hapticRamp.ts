import type { HapticImpact } from './haptics'

/**
 * Progressive haptics for a drag that commits at a threshold.
 *
 * As the finger approaches the threshold the ticks get closer together and
 * stronger, so the hand feels the edge before the UI commits; crossing the
 * threshold lands one firm detent. Only band changes emit — never per frame —
 * and moving back disarms bands with hysteresis so a finger resting on an
 * edge cannot buzz.
 *
 * The emitter is injected so this module stays free of native imports and can
 * be exercised by pure tests (see tests/hapticRamp.test.ts).
 */

export interface HapticRampStep {
  /** Band start as a fraction of the commit threshold (1 = the threshold). */
  readonly at: number
  readonly kind: HapticImpact
}

/**
 * Rising approach ticks. The spacing shrinks (0.17 · 0.14 · 0.10 · 0.04 of
 * the threshold) while the intensity rises, which reads as acceleration
 * toward the limit. soft/light are the same predefined effect on Android but
 * stay distinct on iOS.
 */
export const HAPTIC_RAMP_STEPS: readonly HapticRampStep[] = [
  { at: 0.55, kind: 'soft' },
  { at: 0.72, kind: 'soft' },
  { at: 0.86, kind: 'light' },
  { at: 0.96, kind: 'medium' },
]

/** Fired once when the finger crosses the commit threshold. */
export const HAPTIC_RAMP_DETENT: HapticImpact = 'rigid'

export interface HapticRampOptions {
  /** Commit threshold, in the same 0..1 units passed to `update`. */
  readonly threshold: number
  /** Emits one tick. */
  readonly emit: (kind: HapticImpact) => void
  readonly steps?: readonly HapticRampStep[]
  /** Progress that must be crossed backwards before a band re-arms. */
  readonly hysteresis?: number
  /**
   * Minimum gap between a band and the previous kept band or the detent, in
   * the same normalized units as the steps. A drag with little travel to
   * commit gets fewer ticks instead of a clump: short grabs speak with two or
   * three steps, not four, and the band that would buzz a few points before
   * the detent is dropped. Per-gesture callers override this through
   * `reset(tuning)`.
   */
  readonly minGap?: number
}

/** Per-gesture overrides for a ramp whose normalized input spans a measured
 * travel: callers that know the gesture in points convert their point
 * constants here once, at the start of the drag. */
export interface HapticRampTuning {
  /** Minimum gap between two bands, in the same units passed to `update`. */
  readonly minGap?: number
  /** Backoff, in the same units passed to `update`, before a band or the
   * detent re-arms. */
  readonly hysteresis?: number
}

export interface HapticRamp {
  /** Call on every drag update; safe to call once per frame. */
  update(progress: number): void
  /** Whether the current gesture already crossed the threshold. */
  didDetent(): boolean
  /**
   * Re-arms for the next gesture (call when the drag begins, and again when
   * it ends or cancels). `tuning` re-thins the ladder and the rearm
   * hysteresis for this gesture's travel, so a short approach does not fire
   * four ticks in a few points.
   */
  reset(tuning?: HapticRampTuning): void
}

/** Drops the bands that would sit closer than `minGap` to the previous
 * kept band or to the detent. The detent counts as the final step: a band a
 * few points before the commit would double-buzz instead of landing clean.
 * A gesture with very little road left can end up with no bands at all; then
 * only the detent sounds. */
function thinSteps(steps: readonly HapticRampStep[], minGap: number): readonly HapticRampStep[] {
  if (minGap <= 0) return steps
  const kept: HapticRampStep[] = []
  let last = Number.NEGATIVE_INFINITY
  for (const step of steps) {
    if (step.at - last < minGap) continue
    kept.push(step)
    last = step.at
  }
  while (kept.length > 0 && 1 - kept[kept.length - 1].at < minGap) kept.pop()
  return kept
}

export function createHapticRamp({
  threshold,
  emit,
  steps = HAPTIC_RAMP_STEPS,
  hysteresis = 0.03,
  minGap = 0,
}: HapticRampOptions): HapticRamp {
  let activeSteps = thinSteps(steps, minGap)
  let rearm = hysteresis
  let level = 0
  let detentFired = false

  return {
    update(progress) {
      const scaled = threshold > 0 ? progress / threshold : 0
      // The detent wins the update: a fling can cross the top band and the
      // threshold together, and emitting the band too would make the two
      // vibrations supersede each other instead of landing one clean stop.
      if (scaled >= 1) {
        if (!detentFired) {
          detentFired = true
          level = activeSteps.length
          emit(HAPTIC_RAMP_DETENT)
        }
        return
      }
      if (detentFired && scaled < 1 - rearm) detentFired = false
      let next = 0
      while (next < activeSteps.length && scaled >= activeSteps[next].at) next++
      if (next > level) {
        // A fast fling can cross several bands in one update: emit only the
        // last one so a single frame never rattles.
        emit(activeSteps[next - 1].kind)
      } else if (next < level) {
        // Moving back: disarm several bands at once, silently, with
        // hysteresis, so the tick only re-arms once the finger is clearly
        // below it.
        let armed = 0
        while (armed < activeSteps.length && scaled >= activeSteps[armed].at - rearm) armed++
        next = armed
      }
      level = next
    },
    didDetent: () => detentFired,
    reset(tuning) {
      activeSteps = thinSteps(steps, tuning?.minGap ?? minGap)
      rearm = tuning?.hysteresis ?? hysteresis
      level = 0
      detentFired = false
    },
  }
}
