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
 * panel lead the finger slightly, so it visibly appears sooner. Used by the
 * close drag, whose short peek benefits from it. */
export const SIDEBAR_DRAG_GAIN = 1.35

/** Open drags map finger travel 1:1 so the 90% preview cap lands exactly when
 * the finger reaches the right edge. With the leading gain the panel would
 * stop ~26% of the width before the edge and the rest of the drag would be
 * dead travel, which reads as an abrupt stop instead of building resistance.
 * The ease-out still makes the panel lead early, so it does not feel sluggish. */
export const SIDEBAR_OPEN_DRAG_GAIN = 1

/** Finger progress at which both sidebar drags commit on release. */
export const SIDEBAR_COMMIT_PROGRESS = 0.35

/** Furthest the panel slides left while the close drag is still previewing,
 * as a fraction of the width — the predictive-back peek. */
export const SIDEBAR_CLOSE_PREVIEW_FRACTION = 0.25

/** Cap for the open drag's visible fraction: the panel stops with 10% of the
 * width still off-screen and the release spring covers the rest. Kept
 * separate from the close peek (25%) because opening wants a tighter limit. */
export const SIDEBAR_OPEN_PREVIEW_FRACTION = 0.9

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

/**
 * Start Y of the touch, reconstructed from the recognizer's current
 * location minus its translation. On Android `locationInAttachedView()`
 * returns the current ACTION_MOVE position, not where the finger went
 * down, so a swipe that arcs upward/downward while crossing touchSlop
 * reads a start displaced by that drift — enough to exit a gesture
 * exclusion zone that the touch actually began inside (same trick as
 * the Perfil pager's `isInsidePagerGestureZone`).
 */
export function sidebarGestureStartY(locationY: number, translationY: number): number {
  return locationY - translationY
}

/** Line heights the pocket-carousel zone derivation needs (structural subset of the theme typography). */
export interface CarouselZoneTypography {
  readonly displayLg: { readonly lineHeight: number }
  readonly headlineMd: { readonly lineHeight: number }
  readonly headlineLg: { readonly lineHeight: number }
  readonly titleMd: { readonly lineHeight: number }
  readonly bodySm: { readonly lineHeight: number }
  readonly labelMd: { readonly lineHeight: number }
  readonly labelSm: { readonly lineHeight: number }
}

/** Spacing steps the pocket-carousel zone derivation needs (structural subset of the theme spacing). */
export interface CarouselZoneSpacing {
  readonly xxs: number
  readonly xs: number
  readonly sm: number
  readonly md: number
  readonly lg: number
}

// Mirrors of the fixed geometry the derivation reads from other files —
// keep in sync: Button sm minHeight (components/ui/Button.tsx), and the
// pocket card budget constants (screens/movements/PocketCarousel.tsx:
// PANEL_EDGE_INSET, PILL_VERTICAL_PADDING, CIRCLE_SIZE).
const BUTTON_SM_MIN_HEIGHT = 44
const PANEL_EDGE_INSET = 1
const PILL_VERTICAL_PADDING = 3
const CIRCLE_SIZE = 28
/** Margin below the carousel included in its zone, so a swipe starting in
 * the gap right under the cards still belongs to the carousel area. */
const CAROUSEL_ZONE_BOTTOM_MARGIN = 16

/**
 * Bottom offset (from the FloatingHeader content top) of the MovimientosHome
 * pocket-carousel exclusion zone: the liquidity hero (label + amount) +
 * section gap + the "Bolsillos" header row + section gap + carousel height
 * (card + sm padding top/bottom), plus a bottom margin.
 * Derived from the live typography because the hero, the header row and
 * the card budget scale with the device font scale (clamped to 1.3): at
 * scale 1.0 the bottom is 357, at 1.3 it is 398. The card-budget half
 * mirrors PocketCarousel's `cardHeight` computation: if that budget
 * changes, mirror it here too.
 */
export function movimientosCarouselExclusionBottom(
  typography: CarouselZoneTypography,
  spacing: CarouselZoneSpacing,
): number {
  const liquidityHeroHeight =
    spacing.sm +
    typography.labelMd.lineHeight +
    spacing.xxs +
    typography.displayLg.lineHeight +
    spacing.sm
  const headerRowHeight = Math.max(BUTTON_SM_MIN_HEIGHT, typography.headlineMd.lineHeight)
  const headerHeight = Math.max(
    typography.labelSm.lineHeight + PILL_VERTICAL_PADDING * 2 + 2,
    typography.labelMd.lineHeight,
  )
  const footerHeight = Math.max(CIRCLE_SIZE, typography.bodySm.lineHeight)
  const cardHeight =
    Math.ceil(
      PANEL_EDGE_INSET +
        spacing.md +
        headerHeight +
        spacing.sm +
        spacing.md * 2 +
        typography.titleMd.lineHeight +
        spacing.xxs +
        typography.bodySm.lineHeight +
        spacing.sm +
        typography.headlineLg.lineHeight +
        spacing.sm +
        footerHeight,
    ) + spacing.xs
  const carouselHeight = cardHeight + spacing.sm * 2
  return (
    liquidityHeroHeight +
    spacing.md +
    headerRowHeight +
    spacing.md +
    carouselHeight +
    CAROUSEL_ZONE_BOTTOM_MARGIN
  )
}

/**
 * Screen areas (offsets from the FloatingHeader content top) where a
 * horizontal child owns the swipe and the sidebar open gesture must not
 * claim it: the ancestor recognizer otherwise wins over horizontal
 * children, so these zones are carved out in `gestureRecognizerShouldBegin`.
 * PlanHome's chart block is a fixed 340dp zone; MovimientosHome's pocket
 * carousel bottom is derived (see above) because it scales with font size.
 *
 * Known tradeoff: the zones are anchored to the screen, not to the
 * (externally scrolling) lists that host the children. At rest they cover
 * the child plus its margin exactly; once the outer list scrolls, the
 * strip below the relocated child stays unarmed for the sidebar until the
 * finger starts lower — the sidebar button always remains available.
 */
const PLAN_CHART_ZONE_BOTTOM = 340

/** Whether a sidebar-open swipe starts inside a child-owned exclusion zone. */
export function isInSidebarGestureExclusion(
  route: string | null | undefined,
  startY: number,
  contentTop: number,
  movimientosCarouselBottom: number,
): boolean {
  if (!route) return false
  const offset = startY - contentTop
  if (route === 'PlanHome') return offset >= 0 && offset <= PLAN_CHART_ZONE_BOTTOM
  if (route === 'MovimientosHome') return offset >= 0 && offset <= movimientosCarouselBottom
  return false
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/**
 * Open progress measured against the distance left to the edge, not the
 * full width: a swipe starting mid-screen would otherwise have to reach
 * the edge to open. The start is clamped so the panel gain stays bounded.
 */
export function sidebarOpenProgress(translationX: number, startX: number, width: number): number {
  const clampedStart = Math.min(startX, width * 0.7)
  return clamp01((translationX * SIDEBAR_OPEN_DRAG_GAIN) / Math.max(width - clampedStart, 1))
}

/** Close progress, mirrored: measured against how far the finger started
 * from the left edge (clamped so a near-edge grab still reads progress). */
export function sidebarCloseProgress(translationX: number, startX: number, width: number): number {
  const clampedStart = Math.max(startX, width * 0.3)
  return clamp01((-translationX * SIDEBAR_DRAG_GAIN) / Math.max(clampedStart, 1))
}

/**
 * Visible panel fraction during an open drag. The ease-out (`1 - (1 - p)^2`,
 * the mirror of the close preview) decelerates into
 * `SIDEBAR_OPEN_PREVIEW_FRACTION`: the panel stops with 10% of the width
 * still off-screen however far the finger goes, so the last stretch reads as
 * a magnetic limit and the release spring finishes the opening. Backdrop
 * opacity and content scale follow this same fraction, keeping the three
 * surfaces coherent.
 */
export function sidebarOpenPanelFraction(progress: number): number {
  const clamped = clamp01(progress)
  return SIDEBAR_OPEN_PREVIEW_FRACTION * (1 - (1 - clamped) ** 2)
}

/** Panel translation during an open drag: from `-width` to 10% of the width
 * still off-screen. The release spring owns that last 10%; the close peek
 * stays independent at 25%. */
export function sidebarOpenPreviewTranslationX(progress: number, width: number): number {
  return -width + sidebarOpenPanelFraction(progress) * width
}

/** Finger translation, in points, from an open grab to the commit point. */
function openCommitTranslation(startX: number, width: number): number {
  const clampedStart = Math.min(startX, width * 0.7)
  return (SIDEBAR_COMMIT_PROGRESS * Math.max(width - clampedStart, 1)) / SIDEBAR_OPEN_DRAG_GAIN
}

/** Close mirror of `openCommitTranslation`. */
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

/**
 * Input for the haptic ramp during an open drag: 0 while the finger is still
 * `SIDEBAR_HAPTIC_RAMP_TRAVEL` points (or the whole available travel, if
 * shorter) away from the commit point, and 1 at the commit point and beyond.
 * The window is a real distance in points, so a mid-screen grab never ticks
 * at touch-down; the commit itself still uses `sidebarOpenProgress`.
 */
export function sidebarOpenRampProgress(
  translationX: number,
  startX: number,
  width: number,
): number {
  const commitTranslation = openCommitTranslation(startX, width)
  const travel = Math.min(SIDEBAR_HAPTIC_RAMP_TRAVEL, commitTranslation)
  const remaining = Math.max(0, commitTranslation - translationX)
  return clamp01(1 - remaining / Math.max(travel, 1))
}

/** Point-based tuning for the open ramp (see `SidebarRampTuning`). */
export function sidebarOpenRampTuning(startX: number, width: number): SidebarRampTuning {
  return rampTuning(Math.min(SIDEBAR_HAPTIC_RAMP_TRAVEL, openCommitTranslation(startX, width)))
}

/** Close mirror of `sidebarOpenRampProgress`. */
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
