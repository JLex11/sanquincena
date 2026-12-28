/** Panel travel per unit of finger travel while dragging. >1 makes the
 * panel lead the finger slightly, so it visibly appears sooner. Used by the
 * close drag, whose short peek benefits from it. */
export const SIDEBAR_DRAG_GAIN = 1.35

/** Finger progress at which the sidebar close drag commits on release. */
export const SIDEBAR_COMMIT_PROGRESS = 0.35

/** Furthest the panel slides left while the close drag is still previewing,
 * as a fraction of the width — the predictive-back peek. */
export const SIDEBAR_CLOSE_PREVIEW_FRACTION = 0.25

/** Longest travel, in points, over which the haptic ramp spreads its ticks
 * before the commit point. `getFrame()` reports points (dp on Android), so
 * this is roughly a quarter of a phone width, not a device pixel count; a
 * grab closer to the commit point uses the shorter travel it actually has. */
export const SIDEBAR_HAPTIC_RAMP_TRAVEL = 96

/** Minimum separation between two ramp ticks and between the last tick and
 * the detent, in points: a short approach drops bands instead of stacking
 * them into a clump. */
export const SIDEBAR_HAPTIC_RAMP_MIN_STEP = 6

/** Backoff, in points, before a band or the detent re-arms: a finger resting
 * on the edge must move this far back before it can tick again. */
export const SIDEBAR_HAPTIC_RAMP_REARM = 3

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

/** Swipe left claims the close gesture. */
export function shouldBeginSidebarClose(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): boolean {
  return shouldBeginHorizontal(translationX, translationY, velocityX, velocityY, -1)
}

/** Structural subset of the theme typography used for pocket-carousel layout. */
export interface CarouselZoneTypography {
  readonly displayXl: { readonly lineHeight: number }
  readonly labelLg: { readonly lineHeight: number }
  readonly headlineMd: { readonly lineHeight: number }
  readonly titleMd: { readonly lineHeight: number }
  readonly bodySm: { readonly lineHeight: number }
}

export interface CarouselZoneSpacing {
  readonly xs: number
  readonly sm: number
  readonly md: number
  readonly lg: number
}

export const POCKET_ACTION_HEIGHT = 48
export const SHARE_BAR_HEIGHT = 44

/** Shared with PocketCarousel to size cards for the current typography. */
export function pocketCardHeight(
  typography: CarouselZoneTypography,
  spacing: CarouselZoneSpacing,
): number {
  return (
    spacing.md * 2 +
    typography.titleMd.lineHeight * 2 +
    typography.headlineMd.lineHeight +
    typography.bodySm.lineHeight +
    spacing.sm
  )
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/** Close progress measured against how far the finger started
 * from the left edge (clamped so a near-edge grab still reads progress). */
export function sidebarCloseProgress(translationX: number, startX: number, width: number): number {
  const clampedStart = Math.max(startX, width * 0.3)
  return clamp01((-translationX * SIDEBAR_DRAG_GAIN) / Math.max(clampedStart, 1))
}

/** Finger translation, in points, from a close grab to the commit point. */
function closeCommitTranslation(startX: number, width: number): number {
  const clampedStart = Math.max(startX, width * 0.3)
  return (SIDEBAR_COMMIT_PROGRESS * Math.max(clampedStart, 1)) / SIDEBAR_DRAG_GAIN
}

/** Normalized ramp tuning for one gesture. Both constants are real points
 * divided by the travel to commit (the ramp input's 0..1 span): a short
 * approach re-arms after the same few points of backoff as a long one, and
 * bands that would sit closer than the minimum gap collapse instead of
 * buzzing as a clump. */
export interface SidebarRampTuning {
  readonly minGap: number
  readonly hysteresis: number
}

function rampTuning(travel: number): SidebarRampTuning {
  const safeTravel = Math.max(travel, 1)
  return {
    minGap: SIDEBAR_HAPTIC_RAMP_MIN_STEP / safeTravel,
    hysteresis: SIDEBAR_HAPTIC_RAMP_REARM / safeTravel,
  }
}

/** Normalized haptic ramp progress during a close drag. */
export function sidebarCloseRampProgress(
  translationX: number,
  startX: number,
  width: number,
): number {
  const commitTranslation = closeCommitTranslation(startX, width)
  const travel = Math.min(SIDEBAR_HAPTIC_RAMP_TRAVEL, commitTranslation)
  const remaining = Math.max(0, commitTranslation + translationX)
  return clamp01(1 - remaining / Math.max(travel, 1))
}

/** Point-based tuning for the close ramp (see `SidebarRampTuning`). */
export function sidebarCloseRampTuning(startX: number, width: number): SidebarRampTuning {
  return rampTuning(Math.min(SIDEBAR_HAPTIC_RAMP_TRAVEL, closeCommitTranslation(startX, width)))
}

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
