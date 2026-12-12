import { describe, expect, test } from 'bun:test'
import {
  isInSidebarGestureExclusion,
  movimientosCarouselExclusionBottom,
  SIDEBAR_COMMIT_PROGRESS,
  SIDEBAR_DRAG_GAIN,
  SIDEBAR_HAPTIC_RAMP_MIN_STEP,
  SIDEBAR_HAPTIC_RAMP_REARM,
  SIDEBAR_HAPTIC_RAMP_TRAVEL,
  SIDEBAR_OPEN_DRAG_GAIN,
  shouldBeginSidebarClose,
  shouldBeginSidebarOpen,
  sidebarClosePreviewTranslationX,
  sidebarCloseProgress,
  sidebarCloseRampProgress,
  sidebarCloseRampTuning,
  sidebarGestureStartY,
  sidebarOpenPanelFraction,
  sidebarOpenPreviewTranslationX,
  sidebarOpenProgress,
  sidebarOpenRampProgress,
  sidebarOpenRampTuning,
} from '../sidebarGesture'

describe('shouldBeginSidebarOpen', () => {
  test('claims a plain horizontal swipe as soon as touchSlop is crossed', () => {
    // Android asks once at ~8dp; a bar above that fails normal swipes.
    expect(shouldBeginSidebarOpen(8, 0, 0, 0)).toBe(true)
    expect(shouldBeginSidebarOpen(4, 0, 0, 0)).toBe(true)
    // Slightly diagonal arcs still open (finger arcs upward while swiping).
    expect(shouldBeginSidebarOpen(9, 6, 0, 0)).toBe(true)
  })

  test('claims velocity-dominant flicks with a little translation', () => {
    expect(shouldBeginSidebarOpen(3, 1, 400, 50)).toBe(true)
    expect(shouldBeginSidebarOpen(2, 0, 150, 0)).toBe(true)
  })

  test('does not claim vertical scrolls or leftward motion', () => {
    expect(shouldBeginSidebarOpen(1, 9, 0, 300)).toBe(false)
    expect(shouldBeginSidebarOpen(3, 8, 0, 0)).toBe(false)
    expect(shouldBeginSidebarOpen(-12, 0, -400, 0)).toBe(false)
    // Velocity alone, without agreeing translation, never claims.
    expect(shouldBeginSidebarOpen(0, 0, 600, 0)).toBe(false)
    expect(shouldBeginSidebarOpen(3, 0, -400, 0)).toBe(false)
  })
})

describe('shouldBeginSidebarClose', () => {
  test('mirrors the open thresholds to the left', () => {
    expect(shouldBeginSidebarClose(-8, 0, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-9, -6, 0, 0)).toBe(true)
    expect(shouldBeginSidebarClose(-3, 1, -400, 50)).toBe(true)
  })

  test('does not claim rightward motion or vertical scrolls', () => {
    expect(shouldBeginSidebarClose(12, 0, 400, 0)).toBe(false)
    expect(shouldBeginSidebarClose(-2, 9, 0, 300)).toBe(false)
  })
})

describe('sidebarGestureStartY', () => {
  test('reconstructs the touch start from the current MOVE location', () => {
    // Android reports the current position: finger began at 200 and has
    // since drifted up 12dp while moving right.
    expect(sidebarGestureStartY(188, -12)).toBe(200)
    expect(sidebarGestureStartY(212, 12)).toBe(200)
    expect(sidebarGestureStartY(200, 0)).toBe(200)
  })
})

describe('movimientosCarouselExclusionBottom', () => {
  // Base lineHeights from theme/tokens.ts; scaling mirrors scaleTypography
  // (rounded lineHeight * factor). Spacing mirrors the spacing tokens.
  const typographyAtScale = (scale: number) => {
    const lh = (lineHeight: number) => ({ lineHeight: Math.round(lineHeight * scale) })
    return {
      displayLg: lh(42),
      labelSm: lh(14),
      labelMd: lh(16),
      titleMd: lh(20),
      bodySm: lh(16),
      headlineMd: lh(24),
      headlineLg: lh(28),
    }
  }
  const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16 }

  test('derives the zone bottom from the scaled typography', () => {
    // Scale 1.0: liquidity hero 76 (sm 8 + labelMd 16 + xxs 2 + displayLg
    // 42 + sm 8) + gap 12 + header row 44 + gap 12 + carousel 197 (card 181
    // + padding 16) + 16 margin = 357.
    expect(movimientosCarouselExclusionBottom(typographyAtScale(1), spacing)).toBe(357)
    // Scale 1.2: hero 87 (8 + 19 + 2 + 50 + 8) + gap 12 + header row 44 +
    // gap 12 + carousel 213 (card 197 + padding 16) + 16 margin = 384.
    expect(movimientosCarouselExclusionBottom(typographyAtScale(1.2), spacing)).toBe(384)
    // Scale 1.3 (the clamp ceiling): hero 94 (8 + 21 + 2 + 55 + 8) + gap 12 +
    // header row 44 + gap 12 + carousel 220 (card 204 + padding 16) +
    // 16 margin = 398.
    expect(movimientosCarouselExclusionBottom(typographyAtScale(1.3), spacing)).toBe(398)
  })
})

describe('isInSidebarGestureExclusion', () => {
  // contentTop = safe-area inset + 64 (FloatingHeader content offset).
  const contentTop = 88
  // Zone bottom at font scale 1.0 (see movimientosCarouselExclusionBottom).
  const carouselBottom = 357

  test('covers the full pocket carousel on MovimientosHome, edges included', () => {
    // Carousel bottom at rest is contentTop + 341; the zone adds 16dp below.
    expect(
      isInSidebarGestureExclusion('MovimientosHome', contentTop, contentTop, carouselBottom),
    ).toBe(true)
    expect(
      isInSidebarGestureExclusion('MovimientosHome', contentTop + 341, contentTop, carouselBottom),
    ).toBe(true)
    expect(
      isInSidebarGestureExclusion('MovimientosHome', contentTop + 357, contentTop, carouselBottom),
    ).toBe(true)
    expect(
      isInSidebarGestureExclusion('MovimientosHome', contentTop + 358, contentTop, carouselBottom),
    ).toBe(false)
    expect(
      isInSidebarGestureExclusion('MovimientosHome', contentTop - 1, contentTop, carouselBottom),
    ).toBe(false)
  })

  test('keeps finger drift from carrying an in-zone start out of the zone', () => {
    // Swipe starts just inside the carousel bottom edge but the finger has
    // drifted 10dp further down by the time shouldBegin is asked: the raw
    // location is past the zone, the reconstructed start is not.
    const startY = sidebarGestureStartY(contentTop + 363, 10)
    expect(isInSidebarGestureExclusion('MovimientosHome', startY, contentTop, carouselBottom)).toBe(
      true,
    )
    // Same at the top edge: started at the zone top, drifted above it.
    const topStartY = sidebarGestureStartY(contentTop - 8, -8)
    expect(
      isInSidebarGestureExclusion('MovimientosHome', topStartY, contentTop, carouselBottom),
    ).toBe(true)
  })

  test('keeps the Plan chart zone unchanged', () => {
    expect(
      isInSidebarGestureExclusion('PlanHome', contentTop + 340, contentTop, carouselBottom),
    ).toBe(true)
    expect(
      isInSidebarGestureExclusion('PlanHome', contentTop + 341, contentTop, carouselBottom),
    ).toBe(false)
  })

  test('does not exclude other routes or unknown routes', () => {
    expect(
      isInSidebarGestureExclusion('HoyHome', contentTop + 100, contentTop, carouselBottom),
    ).toBe(false)
    expect(isInSidebarGestureExclusion(null, contentTop + 100, contentTop, carouselBottom)).toBe(
      false,
    )
    expect(
      isInSidebarGestureExclusion(undefined, contentTop + 100, contentTop, carouselBottom),
    ).toBe(false)
  })
})

describe('sidebarOpenProgress', () => {
  test('maps finger travel 1:1 so the cap lands at the edge', () => {
    // width 400, start 20: denominator 380, gain 1.
    expect(sidebarOpenProgress(0, 20, 400)).toBe(0)
    expect(sidebarOpenProgress(100, 20, 400)).toBeCloseTo(100 / 380)
    expect(sidebarOpenProgress(380, 20, 400)).toBe(1)
  })

  test('clamps the start so mid-screen swipes stay bounded', () => {
    // Start past 70% of the width clamps to 280; denominator 120.
    expect(sidebarOpenProgress(60, 350, 400)).toBeCloseTo(60 / 120)
  })

  test('negative travel reads zero', () => {
    expect(sidebarOpenProgress(-50, 20, 400)).toBe(0)
  })
})

describe('sidebarCloseProgress', () => {
  test('mirrors the gain against the grab distance', () => {
    // width 400, grab at 300: denominator 300, gain 1.35.
    expect(sidebarCloseProgress(0, 300, 400)).toBe(0)
    expect(sidebarCloseProgress(-100, 300, 400)).toBeCloseTo((100 * 1.35) / 300)
    expect(sidebarCloseProgress(-400, 300, 400)).toBe(1)
  })

  test('clamps a near-edge grab to 30% of the width', () => {
    expect(sidebarCloseProgress(-60, 40, 400)).toBeCloseTo((60 * 1.35) / 120)
  })
})

describe('sidebarClosePreviewTranslationX', () => {
  test('peeks at most 25% of the width, eased like the back transitions', () => {
    expect(sidebarClosePreviewTranslationX(0, 400)).toBe(0)
    // eased(0.5) = 0.75 -> -0.25 * 400 * 0.75
    expect(sidebarClosePreviewTranslationX(0.5, 400)).toBeCloseTo(-75)
    expect(sidebarClosePreviewTranslationX(1, 400)).toBeCloseTo(-100)
  })

  test('clamps out-of-range progress', () => {
    expect(sidebarClosePreviewTranslationX(2, 400)).toBeCloseTo(-100)
    expect(sidebarClosePreviewTranslationX(-1, 400)).toBe(0)
  })
})
describe('sidebarOpenPanelFraction', () => {
  test('eases out into the 10%-hidden cap', () => {
    expect(sidebarOpenPanelFraction(0)).toBe(0)
    // 0.9 × eased(0.5) = 0.675.
    expect(sidebarOpenPanelFraction(0.5)).toBeCloseTo(0.675)
    // At the commit point the preview is still on its way (52% visible): the
    // detent marks the commit, not the visual edge. Pinned so changing the
    // curve cannot silently move the documented number.
    expect(sidebarOpenPanelFraction(SIDEBAR_COMMIT_PROGRESS)).toBeCloseTo(0.51975)
    // The drag never reaches fully open; the release spring covers the 10%.
    expect(sidebarOpenPanelFraction(1)).toBeCloseTo(0.9)
  })

  test('clamps out-of-range progress', () => {
    expect(sidebarOpenPanelFraction(-1)).toBe(0)
    expect(sidebarOpenPanelFraction(2)).toBeCloseTo(0.9)
  })
})

describe('sidebarOpenPreviewTranslationX', () => {
  test('stops with 10% of the width still off-screen', () => {
    expect(sidebarOpenPreviewTranslationX(0, 400)).toBe(-400)
    // 0.675 visible -> -400 + 270 = -130.
    expect(sidebarOpenPreviewTranslationX(0.5, 400)).toBeCloseTo(-130)
    // Opening is tighter than the close peek: the last 10% stays hidden.
    expect(sidebarOpenPreviewTranslationX(1, 400)).toBeCloseTo(-40)
  })

  test('clamps out-of-range progress', () => {
    expect(sidebarOpenPreviewTranslationX(-1, 400)).toBe(-400)
    expect(sidebarOpenPreviewTranslationX(2, 400)).toBeCloseTo(-40)
  })
})

describe('sidebar haptic ramp progress', () => {
  // Phone-class width in points: getFrame() reports dp, not device pixels.
  const width = 400
  const openCommit = (start: number) =>
    (SIDEBAR_COMMIT_PROGRESS * Math.max(width - Math.min(start, width * 0.7), 1)) /
    SIDEBAR_OPEN_DRAG_GAIN
  const closeCommit = (start: number) =>
    (SIDEBAR_COMMIT_PROGRESS * Math.max(start, width * 0.3)) / SIDEBAR_DRAG_GAIN

  test('the detent lands exactly on the commit point', () => {
    const start = 20
    const commit = openCommit(start)
    // Cross-check the two functions: the commit is judged by
    // sidebarOpenProgress and the ramp must reach 1 on that same point.
    expect(sidebarOpenProgress(commit, start, width)).toBeCloseTo(SIDEBAR_COMMIT_PROGRESS)
    expect(sidebarOpenRampProgress(commit, start, width)).toBeCloseTo(1)
    expect(sidebarOpenRampProgress(commit - 1, start, width)).toBeLessThan(1)
  })

  test('open from the edge caps the window at the nominal travel', () => {
    const start = 20
    const commit = openCommit(start)
    expect(commit).toBeGreaterThan(SIDEBAR_HAPTIC_RAMP_TRAVEL)
    // The grab point is farther than the window, so the input stays clamped
    // to 0 instead of going negative.
    expect(sidebarOpenRampProgress(0, start, width)).toBe(0)
    expect(sidebarOpenRampProgress(commit - SIDEBAR_HAPTIC_RAMP_TRAVEL, start, width)).toBeCloseTo(
      0,
    )
    expect(
      sidebarOpenRampProgress(commit - SIDEBAR_HAPTIC_RAMP_TRAVEL / 2, start, width),
    ).toBeCloseTo(0.5)
    expect(sidebarOpenRampProgress(commit + 50, start, width)).toBe(1)
  })

  test('open from mid-screen fits the window to the available travel', () => {
    const start = 350
    const commit = openCommit(start)
    expect(commit).toBeLessThan(SIDEBAR_HAPTIC_RAMP_TRAVEL)
    // Never ticks at touch-down, and the detent still lands on the commit.
    expect(sidebarOpenRampProgress(0, start, width)).toBe(0)
    expect(sidebarOpenRampProgress(commit / 2, start, width)).toBeCloseTo(0.5)
    expect(sidebarOpenRampProgress(commit, start, width)).toBeCloseTo(1)
  })

  test('open tuning keeps the point constants over the real input', () => {
    const edge = sidebarOpenRampTuning(20, width)
    const edgeSample = openCommit(20) - 10
    // The input is linear: 6 pt of finger must widen the normalized input by
    // exactly minGap, and 3 pt by exactly the rearm hysteresis. This catches a
    // travel divided in the wrong place without copying the implementation's
    // formula into the test.
    expect(
      sidebarOpenRampProgress(edgeSample, 20, width) -
        sidebarOpenRampProgress(edgeSample - SIDEBAR_HAPTIC_RAMP_MIN_STEP, 20, width),
    ).toBeCloseTo(edge.minGap)
    expect(
      sidebarOpenRampProgress(edgeSample, 20, width) -
        sidebarOpenRampProgress(edgeSample - SIDEBAR_HAPTIC_RAMP_REARM, 20, width),
    ).toBeCloseTo(edge.hysteresis)

    const mid = sidebarOpenRampTuning(350, width)
    const midSample = openCommit(350) - 10
    expect(
      sidebarOpenRampProgress(midSample, 350, width) -
        sidebarOpenRampProgress(midSample - SIDEBAR_HAPTIC_RAMP_MIN_STEP, 350, width),
    ).toBeCloseTo(mid.minGap)
    expect(mid.minGap).toBeGreaterThan(edge.minGap)
  })

  test('close mirrors the mapping and its tuning', () => {
    const start = 300
    const commit = closeCommit(start)
    expect(commit).toBeLessThan(SIDEBAR_HAPTIC_RAMP_TRAVEL)
    expect(sidebarCloseProgress(-commit, start, width)).toBeCloseTo(SIDEBAR_COMMIT_PROGRESS)
    expect(sidebarCloseRampProgress(0, start, width)).toBe(0)
    expect(sidebarCloseRampProgress(-commit / 2, start, width)).toBeCloseTo(0.5)
    expect(sidebarCloseRampProgress(-commit, start, width)).toBeCloseTo(1)
    expect(sidebarCloseRampProgress(-commit - 50, start, width)).toBe(1)

    const sample = -commit / 2
    expect(
      sidebarCloseRampProgress(sample, start, width) -
        sidebarCloseRampProgress(sample + SIDEBAR_HAPTIC_RAMP_MIN_STEP, start, width),
    ).toBeCloseTo(sidebarCloseRampTuning(start, width).minGap)
  })

  test('close from near the edge also fits the window to the available travel', () => {
    // A grab inside 30% of the width clamps to 0.3 × width, so the commit
    // sits only ~31 pt away.
    const start = 40
    const commit = closeCommit(start)
    expect(commit).toBeCloseTo((SIDEBAR_COMMIT_PROGRESS * width * 0.3) / SIDEBAR_DRAG_GAIN)
    expect(sidebarCloseRampProgress(0, start, width)).toBe(0)
    expect(sidebarCloseRampProgress(-commit, start, width)).toBeCloseTo(1)
    // The near-edge grab has a shorter window, so its normalized gap is wider.
    expect(sidebarCloseRampTuning(start, width).minGap).toBeGreaterThan(
      sidebarCloseRampTuning(300, width).minGap,
    )
  })
})
