/**
 * Pure math for the sidebar edge pan: when the recognizer may claim the
 * gesture, and how finger travel maps to panel travel. Kept out of
 * AppSidebar so the thresholds are unit-testable (see perfilTabs.ts for
 * the same pattern on the Perfil pager).
 *
 * Android asks `gestureRecognizerShouldBegin` exactly once, when the touch
 * crosses touchSlop (~8dp); answering false there fails the whole swipe.
 * The distance bar therefore has to accept at slop — the old `> 10dp` bar
 * rejected plain horizontal swipes whose first ask arrived at ~8dp with a
 * modest velocity, so the panel only appeared on a faster second swipe.
 */

/** Panel travel per unit of finger travel while dragging. >1 makes the
 * panel lead the finger slightly, so it visibly appears sooner. */
export const SIDEBAR_DRAG_GAIN = 1.35

const MIN_BEGIN_TRANSLATION = 4
const MIN_VELOCITY_TRANSLATION = 2
const MIN_BEGIN_VELOCITY = 150

function shouldBeginHorizontal(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
  direction: 1 | -1,
): boolean {
  const distance = translationX * direction
  const velocity = velocityX * direction
  const distanceDominant = distance >= MIN_BEGIN_TRANSLATION && distance > Math.abs(translationY)
  const velocityDominant =
    distance >= MIN_VELOCITY_TRANSLATION &&
    velocity >= MIN_BEGIN_VELOCITY &&
    velocity > Math.abs(velocityY) &&
    Math.sign(velocityX) === Math.sign(translationX)
  return distanceDominant || velocityDominant
}

/** Swipe right claims the open gesture. */
export function shouldBeginSidebarOpen(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  return shouldBeginHorizontal(translationX, translationY, velocityX, velocityY, 1)
}

/** Swipe left claims the close gesture. */
export function shouldBeginSidebarClose(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  return shouldBeginHorizontal(translationX, translationY, velocityX, velocityY, -1)
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Open progress measured against the distance left to the edge, not the
 * full width: a swipe starting mid-screen would otherwise have to reach
 * the edge to open. The start is clamped so the panel gain stays bounded.
 */
export function sidebarOpenProgress(translationX: number, startX: number, width: number): number {
  const clampedStart = Math.min(startX, width * 0.7)
  return clamp01((translationX * SIDEBAR_DRAG_GAIN) / Math.max(width - clampedStart, 1))
}

/** Close progress, mirrored: measured against how far the finger started
 * from the left edge (clamped so a near-edge grab still reads progress). */
export function sidebarCloseProgress(translationX: number, startX: number, width: number): number {
  const clampedStart = Math.max(startX, width * 0.3)
  return clamp01((-translationX * SIDEBAR_DRAG_GAIN) / Math.max(clampedStart, 1))
}

/** Furthest the panel slides left while the close drag is still previewing,
 * as a fraction of the width — the predictive-back peek (the stack's
 * zoomBackTransition travels ~28% of the width over the full gesture). */
export const SIDEBAR_CLOSE_PREVIEW_FRACTION = 0.25

/**
 * Panel translation during a close drag: eased (same curve as the stack's
 * back transitions) toward at most the preview fraction of the width, so
 * the finger's full travel reads as transition progress instead of hauling
 * the panel off-screen. The content un-zooms with the raw progress; the
 * commit on release (progress or velocity) animates the rest of the way.
 */
export function sidebarClosePreviewTranslationX(progress: number, width: number): number {
  const clamped = clamp01(progress)
  const eased = 1 - (1 - clamped) ** 2
  const peek = -SIDEBAR_CLOSE_PREVIEW_FRACTION * width * eased
  return peek === 0 ? 0 : peek
}
