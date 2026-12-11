/**
 * Pure math for the vertical debt-card pager (wallet stack): when the pan
 * may claim the gesture, how overshoot is damped, where a release settles,
 * and the stack geometry while dragging. Kept out of the screen component
 * so the thresholds are unit-testable, mirroring perfilTabs.ts (the
 * horizontal Perfil pager) rotated to the Y axis.
 *
 * Sign convention for 'progress': 0 = settled on the active card,
 * > 0 = dragging toward the next card (content moves up, so the finger
 * travels up / velocityY is negative), < 0 = toward the previous card.
 */

/** Visible strip (px) of the neighbouring card above/below the front card. */
export const DEBT_CARD_PEEK = 60

/** Extra transparent gesture height below the stack slots: the pan and the
 * peek tap zones extend this far below the visible strips so the lower
 * area under the cards stays easy to swipe/tap. */
export const DEBT_CARD_BOTTOM_GESTURE_HEIGHT = 96

/** Drag fraction of one card travel that commits to the neighbour on release. */
export const DEBT_CARD_SWIPE_PROGRESS_THRESHOLD = 0.35

/** Release velocity (px/s) that commits to the neighbour regardless of drag. */
export const DEBT_CARD_SWIPE_VELOCITY_THRESHOLD = 400

// Mirrors shouldBeginTabSwipe in perfilTabs.ts: Android asks
// 'gestureRecognizerShouldBegin' once, when the touch crosses slop
// (~8dp), so the distance bar sits below that and the velocity path needs
// real agreeing translation before it can claim the gesture.
const MIN_BEGIN_TRANSLATION = 4
const MIN_BEGIN_VELOCITY = 120

/**
 * Whether a vertical pan should be claimed as a debt-card swipe: the
 * motion must be clearly vertical so taps and horizontal pans keep their
 * gestures. A clearly horizontal velocity vetoes the claim even when the
 * translation already leans vertical (the finger is flicking sideways).
 */
export function shouldBeginDebtCardSwipe(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  const distanceDominant =
    Math.abs(translationY) >= MIN_BEGIN_TRANSLATION &&
    Math.abs(translationY) > Math.abs(translationX) * 1.25
  const velocityDominant =
    Math.abs(translationY) >= MIN_BEGIN_TRANSLATION &&
    Math.abs(velocityY) >= MIN_BEGIN_VELOCITY &&
    Math.abs(velocityY) > Math.abs(velocityX) * 1.35 &&
    Math.sign(velocityY) === Math.sign(translationY)
  const horizontalVelocityDominant =
    Math.abs(velocityX) >= MIN_BEGIN_VELOCITY && Math.abs(velocityX) > Math.abs(velocityY) * 1.35
  if (horizontalVelocityDominant) return false
  return distanceDominant || velocityDominant
}

const RUBBER_BAND_FACTOR = 0.35

/**
 * Amortizes drag past the valid range, mirroring rubberBandOffset in
 * perfilTabs.ts (factor 0.35) collapsed to a symmetric range: offsets
 * within [-maxOffset, maxOffset] pass through untouched; the overshoot
 * beyond either end is scaled by the factor, preserving the sign.
 *
 * 'maxOffset' defaults to 0 — the at-an-end case, where every nonzero
 * drag is overshoot. Mid-pager, pass the one-card travel bound so normal
 * drags stay 1:1 and only travel past the neighbouring card damps.
 */
export function rubberBandDebtCardOffset(offset: number, maxOffset = 0): number {
  const limit = Math.abs(maxOffset)
  if (offset > limit) return limit + (offset - limit) * RUBBER_BAND_FACTOR
  if (offset < -limit) return -limit + (offset + limit) * RUBBER_BAND_FACTOR
  return offset
}

/**
 * Target card index when the drag ends: a strong release velocity decides
 * first (flick up, velocityY < -threshold, goes to the next card; flick
 * down goes back), otherwise the drag progress past the threshold decides.
 * No wrap-around: the result clamps to [0, count - 1], and a degenerate
 * count settles on 0. An out-of-range activeIndex is clamped first, so the
 * one-step move always starts from a valid card.
 */
export function debtCardTargetIndex(
  activeIndex: number,
  count: number,
  progress: number,
  velocityY: number,
): number {
  if (count <= 1) return 0
  const origin = Math.min(count - 1, Math.max(0, Math.trunc(activeIndex)))
  let delta = 0
  if (velocityY < -DEBT_CARD_SWIPE_VELOCITY_THRESHOLD) delta = 1
  else if (velocityY > DEBT_CARD_SWIPE_VELOCITY_THRESHOLD) delta = -1
  else if (progress > DEBT_CARD_SWIPE_PROGRESS_THRESHOLD) delta = 1
  else if (progress < -DEBT_CARD_SWIPE_PROGRESS_THRESHOLD) delta = -1
  return Math.min(count - 1, Math.max(0, origin + delta))
}

export interface DebtCardStackTransform {
  readonly translateY: number
  readonly scale: number
  /** Signed index distance from the active card. */
  readonly distance: number
}

/**
 * Anchored deck geometry: the front card sits flush at the container top
 * (no reserved space above it) and neighbours stack BELOW it in peek-sized
 * slots: previous card immediately under the front, next card under that
 * one; at the first card the next card takes the immediate below slot.
 * Cards two steps away park below the container (clipped by its overflow)
 * and enter from there. A transition lerps every card between its rest slot
 * under the old active index and its rest slot under the target index, so
 * swiping to the next card sinks the front card DOWN into the back slot
 * (where it becomes the previous-card peek) instead of translating the
 * whole column up: a reorder, not a scroll.
 * Rest anchors (peek=60): front 0, below slots 60/120, parked 180.
 * Scale shrinks with slot depth: 1 / 0.965 / 0.93.
 */
function restSlotOffset(relative: number, activeIndex: number): number {
  if (relative === 0) return 0
  if (relative === -1) return DEBT_CARD_PEEK
  if (relative === 1) return activeIndex === 0 ? DEBT_CARD_PEEK : DEBT_CARD_PEEK * 2
  return DEBT_CARD_PEEK * 3
}

export function debtCardStackTransform(args: {
  index: number
  activeIndex: number
  targetIndex: number
  progress01: number
}): DebtCardStackTransform {
  const { index, activeIndex, targetIndex, progress01 } = args
  const from = restSlotOffset(index - activeIndex, activeIndex)
  const to = restSlotOffset(index - targetIndex, targetIndex)
  const t = Math.min(1, Math.max(0, progress01))
  const offset = from + (to - from) * t
  return {
    translateY: offset,
    scale: 1 - Math.min(Math.abs(offset) / (DEBT_CARD_PEEK * 2), 1) * 0.07,
    distance: index - activeIndex,
  }
}

/**
 * One settle step from `settled` toward `target` (both clamped to the
 * list): multi-card jumps (dots) animate step by step instead of
 * teleporting the stack window.
 */
export function debtCardNextSettleIndex(settled: number, target: number, count: number): number {
  if (count <= 0) return 0
  const from = Math.min(count - 1, Math.max(0, Math.trunc(settled)))
  const to = Math.min(count - 1, Math.max(0, Math.trunc(target)))
  if (to > from) return from + 1
  if (to < from) return from - 1
  return from
}
