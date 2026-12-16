import {
  type Animator,
  GestureRecognizerState,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  useRootContext,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import {
  isInsidePagerGestureZone,
  pagerIndexForOffset,
  resolvePagerTarget,
  rubberBandOffset,
  shouldBeginTabSwipe,
} from './perfilTabs'

export interface PerfilPagerProps {
  /** One full tab page per entry, each in its own vertical ScrollView. */
  pages: readonly ReactNode[]
  activeIndex: number
  onIndexChange: (index: number) => void
  /** Blocks the horizontal pan (e.g. while the keyboard is open). */
  gesturesDisabled?: boolean
  /** Bottom padding applied inside every page's scroll content. */
  bottomInset: number
  topInset?: number
  panelWidth?: number
}

/**
 * Continuous horizontal pager built on a pan gesture and native translation
 * (the AppSidebar pattern): the row of pages follows the finger, then
 * springs to the settle target on release. NitroUI's ScrollView has no
 * horizontal axis and its List has no snap, so the pager is manual by
 * necessity — no native code involved.
 *
 * The pan is only claimed on clearly horizontal motion away from the screen
 * edges, so vertical page scrolls, taps and the predictive-back gesture
 * keep priority. Grabbing the row mid-settle reads the live translation,
 * so interruptions do not jump. Touch hit-testing and accessibility in
 * this renderer use layout frames and ignore ancestor translation
 * (verified on device: pages resting under a translation receive no
 * touches and vanish from the accessibility tree), so once a settle
 * spring lands the offset is baked into the row's marginLeft and its
 * translation is reset to 0 (without remounting the row, so each page's
 * ScrollView keeps its scroll position) — the settled page's layout
 * frame is then the one on screen.
 */
export function PerfilPager({
  pages,
  activeIndex,
  onIndexChange,
  gesturesDisabled = false,
  bottomInset,
  topInset = 0,
  panelWidth,
}: PerfilPagerProps) {
  const { motion, spacing } = useTheme()
  const rootContext = useRootContext()
  const [initialWidth] = useState(() => {
    try {
      return panelWidth ?? rootContext.view.getFrame().width
    } catch {
      return 0
    }
  })
  const [width, setWidth] = useState(initialWidth)

  const containerRef = useRef<ViewRef | null>(null)
  const rowRef = useRef<ViewRef | null>(null)
  const widthRef = useRef(initialWidth)
  widthRef.current = width
  const countRef = useRef(pages.length)
  countRef.current = pages.length
  const gesturesDisabledRef = useRef(gesturesDisabled)
  gesturesDisabledRef.current = gesturesDisabled
  const onIndexChangeRef = useRef(onIndexChange)
  onIndexChangeRef.current = onIndexChange

  const [settledBase, setSettledBase] = useState(activeIndex)
  const settledBaseRef = useRef(activeIndex)
  settledBaseRef.current = settledBase
  const pendingBaseRef = useRef(activeIndex)
  const bakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unlockFrameRef = useRef<number | null>(null)
  const settledRef = useRef(activeIndex)
  const draggingRef = useRef(false)
  const grabIndexRef = useRef(activeIndex)
  const reportedRef = useRef(activeIndex)
  const baseOffsetRef = useRef(-activeIndex * initialWidth)
  const offsetRef = useRef(-activeIndex * initialWidth)
  const animatorRef = useRef<Animator | null>(null)

  // The pan recognizer lives on the container (the row's parent), so it
  // keeps receiving the gesture while the row itself is non-interactive.
  // Guarded because the native view may already be released on unmount.
  const setRowInteractionEnabled = useCallback((enabled: boolean) => {
    try {
      const row = rowRef.current
      if (!row) return
      if (enabled) {
        row.isUserInteractionEnabled = true
      } else {
        row.isUserInteractionEnabled = false
      }
    } catch {
      // Already released by the renderer.
    }
  }, [])

  const cancelUnlockFrame = useCallback(() => {
    if (unlockFrameRef.current !== null) {
      cancelAnimationFrame(unlockFrameRef.current)
      unlockFrameRef.current = null
    }
  }, [])

  // Re-enable touches/scroll only after the translation has been reset to 0
  // over the freshly baked layout (one frame later, so native layout has
  // applied the new marginLeft).
  const unlockInteractionAfterBake = useCallback(() => {
    cancelUnlockFrame()
    unlockFrameRef.current = requestAnimationFrame(() => {
      unlockFrameRef.current = null
      if (draggingRef.current || bakeTimerRef.current !== null) return
      setRowInteractionEnabled(true)
    })
  }, [cancelUnlockFrame, setRowInteractionEnabled])

  const animateToTarget = useCallback(
    (index: number) => {
      const pageWidth = widthRef.current
      const row = rowRef.current
      settledRef.current = index
      pendingBaseRef.current = index
      if (pageWidth > 0) offsetRef.current = -index * pageWidth
      cancelUnlockFrame()
      if (bakeTimerRef.current) {
        clearTimeout(bakeTimerRef.current)
        bakeTimerRef.current = null
      }
      if (pageWidth <= 0 || !row) {
        if (pendingBaseRef.current !== settledBaseRef.current) {
          setSettledBase(pendingBaseRef.current)
        }
        unlockInteractionAfterBake()
        return
      }
      // Keep the row non-interactive from the start of the settle until the
      // offset is baked into layout and translation is back at 0; otherwise
      // touches and vertical scroll hit the previously settled page.
      setRowInteractionEnabled(false)
      // Visual offset is marginLeft (baked settled page) + translation.
      const targetTranslation = (settledBaseRef.current - index) * pageWidth
      try {
        animatorRef.current?.stopAnimation(true)
      } catch {
        // Already released by the renderer.
      }
      try {
        const animator = row.animateSpring(motion.surfaceEnter, 0.9, () => {
          row.setTranslation(targetTranslation, 0, 0)
        })
        animatorRef.current = animator
        animator.startAnimation()
      } catch {
        row.setTranslation(targetTranslation, 0, 0)
      }
      // Bake the settled offset into layout once the spring lands: this
      // renderer's touch hit-testing and accessibility use layout frames
      // and ignore ancestor translation, so a page resting under a
      // translation is unreachable (verified on device). Baking the
      // settled page into marginLeft and resetting translation to 0 (see
      // the settledBase layout effect) puts its layout frame on screen
      // without remounting the row, so page scroll positions survive.
      bakeTimerRef.current = setTimeout(
        () => {
          bakeTimerRef.current = null
          if (draggingRef.current) return
          if (pendingBaseRef.current !== settledBaseRef.current) {
            try {
              animatorRef.current?.stopAnimation(true)
            } catch {
              // Already released by the renderer.
            }
            setSettledBase(pendingBaseRef.current)
          } else {
            try {
              row.setTranslation(0, 0, 0)
            } catch {
              // Already released by the renderer.
            }
            unlockInteractionAfterBake()
          }
        },
        motion.surfaceEnter * 1000 + 80,
      )
    },
    [motion.surfaceEnter, cancelUnlockFrame, setRowInteractionEnabled, unlockInteractionAfterBake],
  )
  // Once marginLeft is re-baked for the new settledBase, sync the row
  // translation in the same layout pass: the visual offset is marginLeft
  // (-settledBase * width) plus translation, so when settledRef matches
  // settledBase this is 0 and the settled page rests at translation 0
  // with its exact layout frame on screen — no remount, so its
  // ScrollView keeps its vertical scroll position.
  useLayoutEffect(() => {
    const translation = offsetRef.current + settledBase * widthRef.current
    try {
      rowRef.current?.setTranslation(translation, 0, 0)
    } catch {
      // Already released by the renderer.
    }
    if (
      translation === 0 &&
      !draggingRef.current &&
      bakeTimerRef.current === null &&
      pendingBaseRef.current === settledBase
    ) {
      unlockInteractionAfterBake()
    }
  }, [settledBase, unlockInteractionAfterBake])

  // Measure after every commit (the SegmentedControl remeasure pattern):
  // View has no layout-change listener, and the measured width snaps the row
  // back onto the settled page when it changes (rotation, first layout).
  const measuredWidthRef = useRef(0)
  useLayoutEffect(() => {
    const view = containerRef.current
    if (!view) return
    let frame: number | null = null
    let attempts = 0
    const measure = () => {
      const measured = panelWidth ?? view.getFrame().width
      if (measured > 0) {
        if (measured !== measuredWidthRef.current) {
          measuredWidthRef.current = measured
          widthRef.current = measured
          setWidth(measured)
          offsetRef.current = -settledRef.current * measured
          baseOffsetRef.current = offsetRef.current
          rowRef.current?.setTranslation(
            offsetRef.current + settledBaseRef.current * measured,
            0,
            0,
          )
        }
        return
      }
      if (attempts < 2) {
        attempts += 1
        frame = requestAnimationFrame(measure)
      }
    }
    measure()
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
    }
  })

  // Programmatic changes (segmented tap, deep link) spring to the page;
  // changes arriving mid-drag are ignored here via draggingRef, but
  // reportedRef still tracks the programmatic index so the Ended guard
  // does not re-notify that same index.
  useEffect(() => {
    reportedRef.current = activeIndex
    if (draggingRef.current) return
    if (settledRef.current !== activeIndex) animateToTarget(activeIndex)
  }, [activeIndex, animateToTarget])

  const [pan, setPan] = useState(() => new PanGestureRecognizer())
  const panRecreateRef = useRef(0)

  useEffect(() => {
    const recreate = () => {
      if (panRecreateRef.current >= 3) return
      panRecreateRef.current += 1
      setPan(new PanGestureRecognizer())
    }
    try {
      pan.minimumNumberOfTouches = 1
      pan.maximumNumberOfTouches = 1
      pan.gestureRecognizerShouldBegin = (recognizer, view) => {
        if (gesturesDisabledRef.current) return false
        const pageWidth = widthRef.current
        if (pageWidth <= 0) return false
        const location = recognizer.locationInAttachedView()
        const translation = recognizer.translation(view)
        if (!isInsidePagerGestureZone(location.x, translation.x, pageWidth)) return false
        const velocity = recognizer.velocity(view)
        return shouldBeginTabSwipe(translation.x, translation.y, velocity.x, velocity.y)
      }
      pan.onPan = (recognizer, view) => {
        const pageWidth = widthRef.current
        const count = countRef.current
        const row = rowRef.current
        if (pageWidth <= 0 || !row) {
          if (
            recognizer.state === GestureRecognizerState.Ended ||
            recognizer.state === GestureRecognizerState.Cancelled ||
            recognizer.state === GestureRecognizerState.Failed
          ) {
            draggingRef.current = false
            setRowInteractionEnabled(true)
          }
          return
        }

        if (recognizer.state === GestureRecognizerState.Began) {
          cancelUnlockFrame()
          if (bakeTimerRef.current) {
            clearTimeout(bakeTimerRef.current)
            bakeTimerRef.current = null
          }
          try {
            animatorRef.current?.stopAnimation(true)
          } catch {
            // Already released by the renderer.
          }
          const liveOffset =
            (row.translation?.x ?? offsetRef.current + settledBaseRef.current * pageWidth) -
            settledBaseRef.current * pageWidth
          baseOffsetRef.current = liveOffset
          offsetRef.current = liveOffset
          grabIndexRef.current = pagerIndexForOffset(liveOffset, pageWidth, count)
          draggingRef.current = true
          // Keep child ScrollViews/controls from receiving ACTION_MOVE
          // while the pager (on the container, above the row) drags.
          setRowInteractionEnabled(false)
          // Apply the Began translation immediately so the first Changed
          // does not jump and a Began -> Ended flick settles from the
          // real offset.
          try {
            const translation = recognizer.translation(view)
            const damped = rubberBandOffset(
              baseOffsetRef.current + translation.x,
              -(count - 1) * pageWidth,
              0,
            )
            offsetRef.current = damped
            row.setTranslation(damped + settledBaseRef.current * pageWidth, 0, 0)
          } catch {
            draggingRef.current = false
            setRowInteractionEnabled(true)
          }
          return
        }

        if (recognizer.state === GestureRecognizerState.Changed) {
          const translation = recognizer.translation(view)
          const damped = rubberBandOffset(
            baseOffsetRef.current + translation.x,
            -(count - 1) * pageWidth,
            0,
          )
          offsetRef.current = damped
          row.setTranslation(damped + settledBaseRef.current * pageWidth, 0, 0)
          // Do not report the current index here: notifying mid-drag
          // re-rendered the parent and raced the programmatic
          // activeIndex effect on release. Ended reports the target.
          return
        }

        if (recognizer.state === GestureRecognizerState.Ended) {
          draggingRef.current = false
          let target = grabIndexRef.current
          try {
            const velocity = recognizer.velocity(view)
            target = resolvePagerTarget({
              offsetX: offsetRef.current,
              velocityX: velocity.x,
              width: pageWidth,
              count,
              originIndex: grabIndexRef.current,
            })
          } catch {
            // Fall back to the page the drag started on; settle still unlocks.
          }
          try {
            if (target !== reportedRef.current) {
              hapticSelection()
              onIndexChangeRef.current(target)
            }
            reportedRef.current = target
          } finally {
            // animateToTarget keeps the row locked until the layout bake lands.
            animateToTarget(target)
          }
          return
        }

        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          draggingRef.current = false
          const target = grabIndexRef.current
          try {
            if (target !== reportedRef.current) {
              hapticSelection()
              reportedRef.current = target
              onIndexChangeRef.current(target)
            }
          } finally {
            // Cancelled/failed gestures settle back and unlock after the bake.
            animateToTarget(target)
          }
        }
      }
      panRecreateRef.current = 0
    } catch {
      recreate()
    }
  }, [animateToTarget, cancelUnlockFrame, pan, setRowInteractionEnabled])

  useEffect(() => {
    return () => {
      if (bakeTimerRef.current) clearTimeout(bakeTimerRef.current)
      cancelUnlockFrame()
      draggingRef.current = false
      try {
        animatorRef.current?.stopAnimation(true)
      } catch {
        // Already released by the renderer.
      }
      setRowInteractionEnabled(true)
    }
  }, [cancelUnlockFrame, setRowInteractionEnabled])

  useEffect(() => {
    return () => {
      try {
        pan.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [pan])

  const gestureRecognizers = useMemo(() => [pan], [pan])

  return (
    <View
      ref={containerRef}
      layout={{ flex: 1, overflow: panelWidth !== undefined ? 'hidden' : undefined }}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
    >
      <View
        ref={rowRef}
        layout={{
          flex: 1,
          flexDirection: 'row',
          marginLeft: width > 0 ? -settledBase * width : undefined,
        }}
      >
        {pages.map((page, index) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: tab pages are identified by position and never reorder
            key={index}
            layout={{ width: width > 0 ? width : undefined, height: '100%' }}
          >
            <ScrollView
              layout={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              contentInsetAdjustmentBehavior="never"
            >
              <ScrollViewContent
                layout={{
                  paddingHorizontal: spacing.pageMargin,
                  paddingTop: topInset + spacing.lg,
                  paddingBottom: bottomInset,
                }}
              >
                {page}
              </ScrollViewContent>
            </ScrollView>
          </View>
        ))}
      </View>
    </View>
  )
}
