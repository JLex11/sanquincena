/**
 * Pure math for the vertical debt-card pager (wallet stack): when the pan
 * may claim the gesture, where a release settles on the circular deck,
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

// Mirrors the swipe-start thresholds of the other manual pagers: Android asks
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

/** Wrap a single step, including a backwards step from the first card. */
export function debtCardIndex(index: number, count: number): number {
  return count > 0 ? ((index % count) + count) % count : 0
}

/** Shortest signed distance around the deck. Keep index order on ties. */
export function debtCardDistance(from: number, to: number, count: number): number {
  const delta = to - from
  return Math.abs(delta) > count / 2 ? delta - Math.sign(delta) * count : delta
}

/** A flick takes precedence over drag distance. Each gesture moves at most one card. */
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
  return debtCardIndex(origin + delta, count)
}

export interface DebtCardStackTransform {
  readonly translateY: number
  readonly scale: number
  /** Signed index distance from the active card. */
  readonly distance: number
}

/** Front, previous, next. With two cards both directions share a strip. */
export function debtCardSlots(active: number, count: number): number[] {
  if (count <= 0) return []
  return [active, debtCardIndex(active - 1, count), debtCardIndex(active + 1, count)].slice(
    0,
    count,
  )
}

/** Union of the current deck and both possible next decks, without duplicate views. */
export function debtCardWindow(active: number, count: number): number[] {
  const indices: number[] = []
  for (let offset = -2; offset <= 2 && indices.length < count; offset++) {
    indices.push(debtCardIndex(active + offset, count))
  }
  return indices
}

/** Paint preloaded cards first, then the two strips, then the front. */
export function debtCardPaintOrder(active: number, front: number, count: number): number[] {
  const slots = debtCardSlots(front, count)
  const order = debtCardWindow(active, count).filter((i) => !slots.includes(i))
  return order.concat(slots.reverse())
}

function restDepth(index: number, active: number, count: number): number {
  const slot = debtCardSlots(active, count).indexOf(index)
  // Keep preloaded cards behind the first strip, inside the visible deck.
  // The transparent gesture area below the deck does not clip them.
  return slot < 0 ? 1 : slot
}

export function debtCardStackTransform(args: {
  index: number
  activeIndex: number
  targetIndex: number
  progress01: number
  count: number
}): DebtCardStackTransform {
  const { index, activeIndex, targetIndex, progress01, count } = args
  const from = restDepth(index, activeIndex, count)
  const to = restDepth(index, targetIndex, count)
  const t = Math.min(1, Math.max(0, progress01))
  const depth = from + (to - from) * t
  return {
    translateY: depth * DEBT_CARD_PEEK,
    scale: 1 - depth * 0.035,
    distance: debtCardDistance(activeIndex, index, count),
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
  return debtCardIndex(from + Math.sign(debtCardDistance(from, to, count)), count)
}
