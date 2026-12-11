import { SharedElement } from 'nitro-ui-navigation'
import {
  type Animator,
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { generateDebtSchedule } from '../../domain/amortization'
import { type DebtCardPreset, resolveDebtCardPreset } from '../../domain/debtCardPresets'
import { formatCOP } from '../../domain/format'
import type { Debt } from '../../domain/types'
import { hapticImpact, hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import {
  DEBT_CARD_HEIGHT,
  DEBT_CARD_STATUS_LABELS,
  DebtCard,
  type DebtCardStatus,
} from './DebtCard'
import {
  DEBT_CARD_BOTTOM_GESTURE_HEIGHT,
  DEBT_CARD_PEEK,
  debtCardNextSettleIndex,
  debtCardStackTransform,
  debtCardTargetIndex,
  rubberBandDebtCardOffset,
  shouldBeginDebtCardSwipe,
} from './debtPagerGesture'

export interface DebtCardPagerProps {
  debts: readonly Debt[]
  /** Controlled settled index (dots / peek taps drive it from the screen). */
  activeIndex: number
  onActiveIndexChange: (index: number) => void
  onOpenDetail: (debtId: string) => void
  /** Anchor ISO used to derive each card status. */
  anchorISO: string
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return Math.min(Math.max(Math.trunc(index), 0), count - 1)
}

function statusForDebt(debt: Debt, anchorISO: string): DebtCardStatus {
  if (debt.balance <= 0) return 'saldada'
  const schedule = generateDebtSchedule(debt, debt.scheduleStartDateISO ?? anchorISO)
  return schedule.negativeAmortization ? 'no_amortiza' : 'activa'
}

interface FrontCardProps {
  debt: Debt
  preset: DebtCardPreset
  status: DebtCardStatus
  /** Only the settled front card is tappable/actionable. */
  enabled: boolean
  cardVariant: 'full' | 'neighbor'
  neighborDirection: 'up' | 'down'
  interactiveRef: React.RefObject<boolean>
  onOpenDetail: (debtId: string) => void
}

/**
 * Card slot, mounted in the same tree shape for front and neighbour roles
 * (SharedElement included): role changes never remount its backdrop Canvas,
 * which used to blank the contour texture for ~100 ms at settle. Only the
 * settled front card is tappable/actionable (`enabled`). No press-scale
 * animation: scaling the source at tap time races the shared-element
 * snapshot and the flight degrades to a cut.
 */
const FrontDebtCard = memo(function FrontDebtCard({
  debt,
  preset,
  status,
  enabled,
  cardVariant,
  neighborDirection,
  interactiveRef,
  onOpenDetail,
}: FrontCardProps) {
  const innerRef = useRef<ViewRef | null>(null)
  const onOpenRef = useRef(onOpenDetail)
  const debtIdRef = useRef(debt.id)
  onOpenRef.current = onOpenDetail
  debtIdRef.current = debt.id
  const [tap] = useState(() => new TapGestureRecognizer())

  const press = useCallback(() => {
    if (!enabled || !interactiveRef.current) return
    onOpenRef.current(debtIdRef.current)
  }, [enabled, interactiveRef])
  const pressRef = useRef(press)
  pressRef.current = press

  useEffect(() => {
    tap.onTap = () => pressRef.current()
    return () => {
      try {
        tap.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [tap])

  useAccessibility(
    innerRef,
    enabled
      ? `${debt.name}, ${formatCOP(debt.balance)}, ${DEBT_CARD_STATUS_LABELS[status]}`
      : undefined,
    'button',
    true,
    false,
    () => pressRef.current(),
  )

  const gestureRecognizers = useMemo(() => [tap], [tap])
  return (
    <SharedElement id={`debt-${debt.id}`}>
      <View ref={innerRef} gestureRecognizers={gestureRecognizers} isUserInteractionEnabled>
        <DebtCard
          name={debt.name}
          kind={debt.kind}
          balance={debt.balance}
          cutoffDay={debt.cutoffDay}
          paymentDay={debt.paymentDay}
          status={status}
          preset={preset}
          variant={cardVariant}
          neighborDirection={neighborDirection}
        />
      </View>
    </SharedElement>
  )
})

/**
 * Vertical wallet pager for debt cards, anchored at the top: the front card
 * sits flush at the container top (no reserved space above it) and neighbours
 * stack below it in peek slots (previous immediately below the front, next
 * below that; at the first card the next card takes the immediate slot). A
 * vertical pan reorders the slots imperatively — the front card sinks to the
 * back slot instead of the column scrolling — then settles through an interpolated animation. External
 * index changes settle one card at a time (no teleporting) and are never
 * reverted by the settle timer. Mirrors PerfilPager's contract (pan on the
 * container, settle spring, haptic on index change) on deck geometry.
 */
export function DebtCardPager({
  debts,
  activeIndex,
  onActiveIndexChange,
  onOpenDetail,
  anchorISO,
}: DebtCardPagerProps) {
  const { motion, spacing } = useTheme()
  const count = debts.length
  const [settledIndex, setSettledIndex] = useState(() => clampIndex(activeIndex, count))
  const settledRef = useRef(settledIndex)
  /** Latest index the outside world (or a finished drag) asked for. */
  const externalRef = useRef(clampIndex(activeIndex, count))
  const draggingRef = useRef(false)
  const animatingRef = useRef(false)
  const interactiveRef = useRef(true)
  const progressRef = useRef(0)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const animGenerationRef = useRef(0)
  const phase2Ref = useRef<{
    active: number
    stepIndex: number
    crossingProgress: number
    endProgress: number
    durationSec: number
    generation: number
  } | null>(null)
  const wrapperRefs = useRef(new Map<string, ViewRef | null>())
  const animatorRefs = useRef(new Map<string, Animator | null>())
  // Stable per-debt ref callbacks: an inline ref callback changes identity
  // on every render, so the renderer detaches/reattaches it on each commit
  // (and may drop the registration when the stack reorders mid-settle,
  // leaving applyWindow writing to stale wrappers). One stable callback per
  // debt id keeps the registration across reorders.
  const wrapperRefCallbacks = useRef(new Map<string, (node: ViewRef | null) => void>())
  const getWrapperRefCallback = useCallback((debtId: string) => {
    const key = debtId
    let callback = wrapperRefCallbacks.current.get(key)
    if (!callback) {
      callback = (node: ViewRef | null) => {
        if (node) wrapperRefs.current.set(debtId, node)
        else {
          wrapperRefs.current.delete(debtId)
          animatorRefs.current.delete(debtId)
        }
      }
      wrapperRefCallbacks.current.set(key, callback)
    }
    return callback
  }, [])
  const onActiveIndexChangeRef = useRef(onActiveIndexChange)
  onActiveIndexChangeRef.current = onActiveIndexChange
  const countRef = useRef(count)
  countRef.current = count
  const debtsRef = useRef(debts)
  debtsRef.current = debts
  // Which card renders on top of the stack. Equals the settled card at rest;
  // flips to the entering card once a drag crosses the midpoint so it rises
  // OVER the sinking front card instead of popping in at settle.
  const [zFrontIndex, setZFrontIndex] = useState(() => clampIndex(activeIndex, count))
  const zFrontRef = useRef(zFrontIndex)
  const setZFront = useCallback((index: number) => {
    const clamped = clampIndex(index, countRef.current)
    if (zFrontRef.current === clamped) return
    zFrontRef.current = clamped
    setZFrontIndex(clamped)
  }, [])

  const windowStatusById = useMemo(() => {
    const map = new Map<string, DebtCardStatus>()
    const active = clampIndex(settledIndex, count)
    for (const index of [active - 2, active - 1, active, active + 1, active + 2]) {
      const debt = debts[index]
      if (debt) map.set(debt.id, statusForDebt(debt, anchorISO))
    }
    return map
  }, [debts, anchorISO, settledIndex, count])

  const transformFor = useCallback((index: number, progress: number, active: number) => {
    const targetIndex = progress > 0 ? active + 1 : progress < 0 ? active - 1 : active
    return debtCardStackTransform({
      index,
      activeIndex: active,
      targetIndex,
      progress01: Math.abs(progress),
    })
  }, [])

  const applyTransform = useCallback(
    (index: number, progress: number, active: number) => {
      const debt = debtsRef.current[index]
      if (!debt) return
      const view = wrapperRefs.current.get(debt.id)
      if (!view) return
      const transform = transformFor(index, progress, active)
      try {
        view.setTranslation(0, transform.translateY, 0)
        view.setScale(transform.scale, transform.scale, 1)
      } catch {
        // Already released by the renderer.
      }
    },
    [transformFor],
  )

  const applyWindow = useCallback(
    (progress: number, active: number) => {
      for (let index = active - 2; index <= active + 2; index += 1) {
        if (index < 0 || index >= countRef.current) continue
        applyTransform(index, progress, active)
      }
    },
    [applyTransform],
  )

  const stopAnimators = useCallback(() => {
    for (const animator of animatorRefs.current.values()) {
      try {
        animator?.stopAnimation(true)
      } catch {
        // Already released by the renderer.
      }
    }
    animatorRefs.current.clear()
  }, [])

  /**
   * Native-animates the whole window to the transforms at `progress`. The
   * native animator runs on the render thread between commits — JS ticks
   * (timers, rAF, even commit-per-frame) never repainted intermediate
   * positions on device: the renderer only paints commit states and
   * native animator frames.
   */
  const animateWindowTo = useCallback(
    (progress: number, active: number, durationSec: number) => {
      for (let index = active - 2; index <= active + 2; index += 1) {
        if (index < 0 || index >= countRef.current) continue
        const debt = debtsRef.current[index]
        if (!debt) continue
        const view = wrapperRefs.current.get(debt.id)
        if (!view) continue
        const transform = transformFor(index, progress, active)
        const translateY = transform.translateY
        const scale = transform.scale
        try {
          animatorRefs.current.get(debt.id)?.stopAnimation(true)
        } catch {
          // Already released by the renderer.
        }
        try {
          const animator = view.animateSpring(durationSec, 0.9, () => {
            view.setTranslation(0, translateY, 0)
            view.setScale(scale, scale, 1)
          })
          animatorRefs.current.set(debt.id, animator)
          animator.startAnimation()
        } catch {
          applyTransform(index, progress, active)
        }
      }
    },
    [applyTransform, transformFor],
  )

  const finishSettle = useCallback((stepIndex: number, generation: number) => {
    if (generation !== animGenerationRef.current) return
    settleTimerRef.current = null
    phase2Ref.current = null
    animatingRef.current = false
    progressRef.current = 0
    const reached = clampIndex(stepIndex, countRef.current)
    const reachedTarget = reached === clampIndex(externalRef.current, countRef.current)
    settledRef.current = reached
    // Restore interactivity here, not only in the settled layout effect:
    // on a snap-back setSettledIndex(reached) bails out with the same
    // value, so that effect never re-runs to re-enable taps.
    interactiveRef.current = reachedTarget
    setSettledIndex(reached)
    if (reachedTarget) {
      onActiveIndexChangeRef.current(reached)
    }
  }, [])

  /**
   * Animates ONE step toward `target` and settles there; the settled layout
   * effect chains further steps while the external target is still ahead,
   * so multi-card jumps never teleport and the parent is only notified
   * once the requested index is actually reached.
   *
   * Native two-phase settle: phase 1 animates to the z-flip crossing
   * progress, a timer commits the stack reorder (phase 2 then starts from
   * the settled layout effect, once the new order is in), and phase 2
   * animates to rest. Committing the reorder mid-flight of a single
   * animator would recreate the wrappers and kill it; splitting at the
   * crossing keeps both halves on uninterrupted native animators — the
   * same contract PerfilPager uses (spring + bake timer).
   */
  const settleTo = useCallback(
    (target: number) => {
      const active = settledRef.current
      const stepIndex = debtCardNextSettleIndex(active, target, countRef.current)
      const endProgress = stepIndex - active
      const startProgress = progressRef.current
      animatingRef.current = true
      interactiveRef.current = false
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
      stopAnimators()
      phase2Ref.current = null
      animGenerationRef.current += 1
      const generation = animGenerationRef.current
      const totalDurationSec = motion.surfaceEnter
      const crossingProgress =
        startProgress < 0.5 && endProgress >= 0.5
          ? 0.5
          : startProgress > -0.5 && endProgress <= -0.5
            ? -0.5
            : null
      if (crossingProgress === null) {
        animateWindowTo(endProgress, active, totalDurationSec)
        progressRef.current = endProgress
        settleTimerRef.current = setTimeout(
          () => finishSettle(stepIndex, generation),
          totalDurationSec * 1000 + 80,
        )
        return
      }
      const span = Math.abs(endProgress - startProgress)
      const phase1Fraction = span === 0 ? 0.5 : Math.abs(crossingProgress - startProgress) / span
      const phase1Sec = totalDurationSec * Math.min(1, Math.max(0.05, phase1Fraction))
      const phase2Sec = Math.max(0.05, totalDurationSec - phase1Sec)
      animateWindowTo(crossingProgress, active, phase1Sec)
      settleTimerRef.current = setTimeout(() => {
        if (generation !== animGenerationRef.current) return
        progressRef.current = crossingProgress
        phase2Ref.current = {
          active,
          stepIndex,
          crossingProgress,
          endProgress,
          durationSec: phase2Sec,
          generation,
        }
        setZFront(crossingProgress > 0 ? active + 1 : active - 1)
      }, phase1Sec * 1000)
    },
    [animateWindowTo, finishSettle, motion.surfaceEnter, setZFront, stopAnimators],
  )

  // External index changes (dots / peek taps): remember the target even
  // mid-animation; the first step starts here when idle.
  useLayoutEffect(() => {
    externalRef.current = clampIndex(activeIndex, countRef.current)
    if (
      !draggingRef.current &&
      !animatingRef.current &&
      externalRef.current !== settledRef.current
    ) {
      settleTo(externalRef.current)
    }
  }, [activeIndex, settleTo])

  // Settled layout: front at translation 0 (its layout frame is on screen).
  // Also clamps when the list shrinks, re-applies transforms when it grows
  // (a new neighbour mounts at translation 0 otherwise), and chains the
  // next settle step toward a still-pending external target.
  // biome-ignore lint/correctness/useExhaustiveDependencies: settledIndex/count/zFrontIndex are intentional re-run triggers; the effect reads refs to stay imperative.
  useLayoutEffect(() => {
    const clamped = clampIndex(settledRef.current, countRef.current)
    if (clamped !== settledRef.current) {
      settledRef.current = clamped
      externalRef.current = clamped
      setSettledIndex(clamped)
      setZFront(clamped)
    }
    if (!draggingRef.current && !animatingRef.current) interactiveRef.current = true
    const phase2 = phase2Ref.current
    if (phase2) {
      // The z-flip commit just landed: snap the window to the crossing
      // transforms under the new order, then run phase 2 natively.
      phase2Ref.current = null
      progressRef.current = phase2.crossingProgress
      applyWindow(phase2.crossingProgress, phase2.active)
      animateWindowTo(phase2.endProgress, phase2.active, phase2.durationSec)
      progressRef.current = phase2.endProgress
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      settleTimerRef.current = setTimeout(
        () => finishSettle(phase2.stepIndex, phase2.generation),
        phase2.durationSec * 1000 + 80,
      )
    } else if (draggingRef.current) {
      applyWindow(progressRef.current, settledRef.current)
    } else if (!animatingRef.current) {
      applyWindow(0, settledRef.current)
    }
    // animating without a pending phase 2: a native animator owns the
    // transforms; applying spreads here would snap the flight.
    const pending = clampIndex(externalRef.current, countRef.current)
    // While a settle is in flight the tick owns the z-front (midpoint
    // flip); resetting here would fight it frame by frame if the external
    // target reverted to the settled index mid-flight.
    if (!draggingRef.current && !animatingRef.current && pending === settledRef.current) {
      setZFront(settledRef.current)
    }
    if (!draggingRef.current && !animatingRef.current && pending !== settledRef.current) {
      settleTo(pending)
    }
  }, [
    settledIndex,
    count,
    zFrontIndex,
    applyWindow,
    animateWindowTo,
    finishSettle,
    settleTo,
    setZFront,
  ])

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
        if (countRef.current <= 1 || animatingRef.current) return false
        const translation = recognizer.translation(view)
        const velocity = recognizer.velocity(view)
        return shouldBeginDebtCardSwipe(translation.x, translation.y, velocity.x, velocity.y)
      }
      pan.onPan = (recognizer, view) => {
        if (
          recognizer.state === GestureRecognizerState.Cancelled ||
          recognizer.state === GestureRecognizerState.Failed
        ) {
          draggingRef.current = false
          externalRef.current = settledRef.current
          settleTo(settledRef.current)
          return
        }
        if (recognizer.state === GestureRecognizerState.Began) {
          if (settleTimerRef.current) {
            clearTimeout(settleTimerRef.current)
            settleTimerRef.current = null
          }
          animGenerationRef.current += 1
          phase2Ref.current = null
          animatingRef.current = false
          stopAnimators()
          draggingRef.current = true
          interactiveRef.current = false
        }
        if (
          recognizer.state === GestureRecognizerState.Began ||
          recognizer.state === GestureRecognizerState.Changed
        ) {
          const translation = recognizer.translation(view)
          // Deck reorder: one full slot change per peek of finger travel.
          const travel = DEBT_CARD_PEEK
          let progress = -translation.y / travel
          progress = Math.min(Math.max(progress, -1), 1)
          const active = settledRef.current
          const atStart = active <= 0 && progress < 0
          const atEnd = active >= countRef.current - 1 && progress > 0
          if (atStart || atEnd) progress = rubberBandDebtCardOffset(progress, 0)
          progressRef.current = progress
          applyWindow(progress, active)
          // Flip render order at the midpoint: the entering card comes to
          // the front of the stack while the old front sinks behind it.
          setZFront(progress > 0.5 ? active + 1 : progress < -0.5 ? active - 1 : active)
          return
        }
        if (recognizer.state === GestureRecognizerState.Ended) {
          const velocity = recognizer.velocity(view)
          const target = debtCardTargetIndex(
            settledRef.current,
            countRef.current,
            progressRef.current,
            velocity.y,
          )
          draggingRef.current = false
          externalRef.current = target
          // settleTo flips the z-front when the animation crosses midpoint.
          if (target !== settledRef.current) hapticSelection()
          settleTo(target)
        }
      }
      panRecreateRef.current = 0
    } catch {
      recreate()
    }
  }, [pan, applyWindow, settleTo, stopAnimators, setZFront])

  // Dispose only the pan instance being replaced; unmount cleanup below
  // owns timers/animators so a recreation cannot strand the settle state.
  useEffect(() => {
    return () => {
      try {
        pan.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [pan])

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
      animGenerationRef.current += 1
      phase2Ref.current = null
      animatingRef.current = false
      draggingRef.current = false
      stopAnimators()
    }
  }, [stopAnimators])

  // Peek tap zones (previous/next strips) step the controlled index.
  const [topTap] = useState(() => new TapGestureRecognizer())
  const [bottomTap] = useState(() => new TapGestureRecognizer())
  const topZoneRef = useRef<ViewRef | null>(null)
  const bottomZoneRef = useRef<ViewRef | null>(null)
  useEffect(() => {
    topTap.onTap = () => {
      if (animatingRef.current || draggingRef.current) return
      hapticImpact('light')
      const settled = settledRef.current
      const target = settled > 0 ? settled - 1 : settled + 1
      onActiveIndexChangeRef.current(clampIndex(target, countRef.current))
    }
    bottomTap.onTap = () => {
      if (animatingRef.current || draggingRef.current) return
      hapticImpact('light')
      onActiveIndexChangeRef.current(clampIndex(settledRef.current + 1, countRef.current))
    }
    return () => {
      try {
        topTap.dispose()
        bottomTap.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [topTap, bottomTap])

  const containerGestureRecognizers = useMemo(() => [pan], [pan])
  const topTapGestureRecognizers = useMemo(() => [topTap], [topTap])
  const bottomTapGestureRecognizers = useMemo(() => [bottomTap], [bottomTap])

  const active = clampIndex(settledIndex, count)
  const nextDebt = active < count - 1 ? debts[active + 1] : undefined
  // Immediate below-front strip occupant: previous card, or next at the first.
  const belowDebt = active > 0 ? debts[active - 1] : nextDebt
  const belowIndex = active > 0 ? active - 1 : active + 1
  const secondBelowDebt = active > 0 ? nextDebt : undefined

  useAccessibility(
    topZoneRef,
    belowDebt
      ? `${belowIndex < active ? 'Tarjeta anterior' : 'Tarjeta siguiente'}: ${belowDebt.name}`
      : undefined,
    'button',
    true,
    false,
    () => {
      if (animatingRef.current || draggingRef.current) return
      const settled = settledRef.current
      const target = settled > 0 ? settled - 1 : settled + 1
      onActiveIndexChangeRef.current(clampIndex(target, countRef.current))
    },
  )
  useAccessibility(
    bottomZoneRef,
    secondBelowDebt ? `Tarjeta siguiente: ${secondBelowDebt.name}` : undefined,
    'button',
    true,
    false,
    () => {
      if (animatingRef.current || draggingRef.current) return
      onActiveIndexChangeRef.current(clampIndex(settledRef.current + 1, countRef.current))
    },
  )

  if (count === 0) return null

  const zFront = clampIndex(zFrontIndex, count)
  const windowIndices: number[] = []
  for (const index of [active - 2, active - 1, active + 1, active + 2, active]) {
    if (index >= 0 && index < count && !windowIndices.includes(index)) {
      windowIndices.push(index)
    }
  }
  // Deck order (back -> front): farthest from the z-front card first, so the
  // entering card crosses over the sinking front card mid-drag.
  windowIndices.sort((a, b) => Math.abs(b - zFront) - Math.abs(a - zFront))

  const containerHeight = DEBT_CARD_HEIGHT + DEBT_CARD_PEEK * 2 + DEBT_CARD_BOTTOM_GESTURE_HEIGHT

  return (
    <View
      gestureRecognizers={containerGestureRecognizers}
      isUserInteractionEnabled
      layout={{ width: '100%', height: containerHeight, overflow: 'hidden' }}
    >
      {windowIndices.map((index) => {
        const debt = debts[index]!
        const isFront = index === active
        const status = windowStatusById.get(debt.id) ?? 'activa'
        const preset = resolveDebtCardPreset(debt, index)
        return (
          <View
            key={debt.id}
            ref={getWrapperRefCallback(debt.id)}
            isUserInteractionEnabled={isFront}
            layout={{
              position: 'absolute',
              top: 0,
              left: spacing.pageMargin,
              right: spacing.pageMargin,
              height: DEBT_CARD_HEIGHT,
            }}
          >
            {/* Same tree shape for every role (see FrontDebtCard): the
                entering card renders the full layout while z-front, so
                settling changes neither the layout nor the backdrop. */}
            <FrontDebtCard
              debt={debt}
              preset={preset}
              status={status}
              enabled={isFront}
              cardVariant={index === zFront ? 'full' : 'neighbor'}
              neighborDirection={index < active ? 'up' : 'down'}
              interactiveRef={interactiveRef}
              onOpenDetail={onOpenDetail}
            />
          </View>
        )
      })}
      {belowDebt ? (
        <View
          ref={topZoneRef}
          gestureRecognizers={topTapGestureRecognizers}
          isUserInteractionEnabled
          layout={{
            position: 'absolute',
            top: DEBT_CARD_HEIGHT,
            left: 0,
            right: 0,
            // Without a second strip below, this zone also covers the
            // extra bottom gesture area.
            height: DEBT_CARD_PEEK + (secondBelowDebt ? 0 : DEBT_CARD_BOTTOM_GESTURE_HEIGHT),
          }}
        />
      ) : null}
      {secondBelowDebt ? (
        <View
          ref={bottomZoneRef}
          gestureRecognizers={bottomTapGestureRecognizers}
          isUserInteractionEnabled
          layout={{
            position: 'absolute',
            top: DEBT_CARD_HEIGHT + DEBT_CARD_PEEK,
            left: 0,
            right: 0,
            height: DEBT_CARD_PEEK + DEBT_CARD_BOTTOM_GESTURE_HEIGHT,
          }}
        />
      ) : null}
    </View>
  )
}
