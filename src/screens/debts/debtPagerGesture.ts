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
export const DEBT_CARD_PEEK = 80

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
  /** 0 = front, settled card (the only interactive one); ±1 = neighbours. */
  readonly distance: number
}

/**
 * Wallet-stack geometry (deck reorder, not a scrolling column). Slots are
 * spaced one peek apart inside a container of cardHeight + 2 * DEBT_CARD_PEEK:
 * previous card at the top slot, front card in the middle, next card at the
 * bottom slot. A swipe reorders the slots (front sinks one peek toward the
 * back, the entering card takes the front slot) instead of translating the
 * whole column by a full card, so the front card barely moves.
 *
 * Effective distance is (index - activeIndex) - progress, clamped to
 * [-1, 1] for translate/scale. Anchors (cardHeight=252, peek=80):
 * previous (-1) at 0, front (0) at DEBT_CARD_PEEK, next (+1) at
 * 2 * DEBT_CARD_PEEK. Neighbours shrink slightly: 1 - |distance| * 0.04.
 */
export function debtCardStackTransform(args: {
  index: number
  activeIndex: number
  progress: number
  cardHeight: number
}): DebtCardStackTransform {
  const { index, activeIndex, progress } = args
  const distance = Math.min(1, Math.max(-1, index - activeIndex - progress))
  return {
    translateY: DEBT_CARD_PEEK + distance * DEBT_CARD_PEEK,
    scale: 1 - Math.abs(distance) * 0.04,
    distance,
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
