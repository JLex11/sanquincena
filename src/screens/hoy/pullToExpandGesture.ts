/**
 * Pure math for the Hoy pull-to-expand breakdown gesture.
 *
 * Android's ScrollView clamps scrollY >= 0 and does not report negative
 * overscroll, so a PanGestureRecognizer drives the pull while the list sits
 * at the top. iOS bounces natively and reports negative contentOffset.y
 * through onScroll, so it commits directly when crossing the threshold.
 */

/** Scroll offset tolerance (pt) considered "at the top" for starting a pull. */
export const PULL_TOP_TOLERANCE = 2

/** Downward pull distance (pt) that commits the breakdown and lands the detent. */
export const PULL_EXPAND_THRESHOLD = 64

/** Minimum downward travel (pt) before a fast fling can commit early. */
export const PULL_EXPAND_MIN_FLING_DISTANCE = 28

/** Downward velocity (pt/s) that commits a fling once past the min distance. */
export const PULL_EXPAND_VELOCITY_Y = 550

/** Asymptotic rubber-band displacement caps (pt) during an Android pull. */
export const PULL_MAX_SURFACE_OFFSET = 28
export const PULL_MAX_HERO_OFFSET = 12

/** Haptic ramp constants (pt), mirroring sidebarGesture.ts. */
export const PULL_HAPTIC_RAMP_TRAVEL = PULL_EXPAND_THRESHOLD
export const PULL_HAPTIC_RAMP_MIN_STEP = 6
export const PULL_HAPTIC_RAMP_REARM = 3

/**
 * Android asks `gestureRecognizerShouldBegin` once when crossing touchSlop
 * (~8dp), so the distance bar accepts at slop instead of a larger threshold.
 */
const MIN_BEGIN_TRANSLATION = 4
const MIN_VELOCITY_TRANSLATION = 2
const MIN_BEGIN_VELOCITY = 150

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export interface PullToExpandPreconditions {
  readonly enabled: boolean
  readonly scrollY: number
  readonly open: boolean
}

export function canStartPullToExpand({
  enabled,
  scrollY,
  open,
}: PullToExpandPreconditions): boolean {
  return enabled && !open && scrollY <= PULL_TOP_TOLERANCE
}

/** Downward vertical-dominant pan claims the pull; sideways drags stay free for the sidebar. */
export function shouldBeginPullToExpand(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  const distanceDominant =
    translationY >= MIN_BEGIN_TRANSLATION && translationY > Math.abs(translationX)
  const velocityDominant =
    translationY >= MIN_VELOCITY_TRANSLATION &&
    velocityY >= MIN_BEGIN_VELOCITY &&
    velocityY > Math.abs(velocityX) &&
    velocityY > 0 &&
    translationY > 0
  return distanceDominant || velocityDominant
}

/** Normalized 0..1 pull progress toward the commit threshold. */
export function pullToExpandProgress(translationY: number): number {
  return clamp01(translationY / PULL_EXPAND_THRESHOLD)
}

/**
 * Smooth asymptotic rubber-band displacement (always strictly below maxOffset
 * for finite drags) so pulling past the threshold feels resistant, not dead.
 */
export function pullToExpandOffset(translationY: number, maxOffset: number): number {
  if (translationY <= 0 || maxOffset <= 0) return 0
  const resistance = maxOffset * 2
  return maxOffset * (1 - 1 / (1 + translationY / resistance))
}

export interface PullRampTuning {
  readonly minGap: number
  readonly hysteresis: number
}

export function pullToExpandRampTuning(): PullRampTuning {
  return {
    minGap: PULL_HAPTIC_RAMP_MIN_STEP / PULL_HAPTIC_RAMP_TRAVEL,
    hysteresis: PULL_HAPTIC_RAMP_REARM / PULL_HAPTIC_RAMP_TRAVEL,
  }
}

export function shouldCommitPullToExpand(
  translationY: number,
  velocityY: number,
  detented: boolean,
): boolean {
  if (detented) return true
  if (translationY >= PULL_EXPAND_THRESHOLD) return true
  return translationY >= PULL_EXPAND_MIN_FLING_DISTANCE && velocityY >= PULL_EXPAND_VELOCITY_Y
}

/** iOS detects pull-to-expand from negative UIScrollView bounce offset. */
export function shouldTriggerIOSOverscrollPull(
  offsetY: number,
  armed: boolean,
  enabled: boolean,
  open: boolean,
): boolean {
  return enabled && !open && armed && offsetY <= -PULL_EXPAND_THRESHOLD
}
