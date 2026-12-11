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
