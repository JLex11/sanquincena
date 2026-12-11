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
 * Vertical wallet pager for debt cards: the front card sits in normal
 * layout at the peek offset (so touches/accessibility see its real frame),
 * neighbours render behind it translated by one card travel, and a vertical
 * pan interpolates every card imperatively before springing to the target.
 * External index changes settle one card at a time (no teleporting) and are
 * never reverted by the settle timer. Mirrors PerfilPager's contract
 * (pan on the container, settle spring, haptic on index change) adapted to
 * the vertical stack geometry.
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
  const wrapperRefs = useRef(new Map<string, ViewRef | null>())
  const animatorRefs = useRef(new Map<string, Animator | null>())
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
    for (const index of [active - 1, active, active + 1]) {
      const debt = debts[index]
      if (debt) map.set(debt.id, statusForDebt(debt, anchorISO))
    }
    return map
  }, [debts, anchorISO, settledIndex, count])

  const applyTransform = useCallback((index: number, progress: number, active: number) => {
    const debt = debtsRef.current[index]
    if (!debt) return
    const view = wrapperRefs.current.get(debt.id)
    if (!view) return
    const transform = debtCardStackTransform({
      index,
      activeIndex: active,
      progress,
      cardHeight: DEBT_CARD_HEIGHT,
    })
    try {
      // debtCardStackTransform assumes a layout origin at 0; our cards bake
      // the settled front offset into layout (top: PEEK), so shift by -PEEK.
      view.setTranslation(0, transform.translateY - DEBT_CARD_PEEK, 0)
      view.setScale(transform.scale, transform.scale, 1)
    } catch {
      // Already released by the renderer.
    }
  }, [])

  const applyWindow = useCallback(
    (progress: number, active: number) => {
      for (let index = active - 1; index <= active + 1; index += 1) {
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
   * Animates ONE step toward `target` and settles there; the settled layout
   * effect chains further steps while the external target is still ahead,
   * so multi-card jumps never teleport and the parent is only notified
   * once the requested index is actually reached.
   */
  const settleTo = useCallback(
    (target: number) => {
      const active = settledRef.current
      const stepIndex = debtCardNextSettleIndex(active, target, countRef.current)
      const toProgress = stepIndex - active
      animatingRef.current = true
      interactiveRef.current = false
      for (let index = active - 1; index <= active + 1; index += 1) {
        if (index < 0 || index >= countRef.current) continue
        const debt = debtsRef.current[index]
        if (!debt) continue
        const view = wrapperRefs.current.get(debt.id)
        if (!view) continue
        const transform = debtCardStackTransform({
          index,
          activeIndex: active,
          progress: toProgress,
          cardHeight: DEBT_CARD_HEIGHT,
        })
        const translateY = transform.translateY - DEBT_CARD_PEEK
        const scale = transform.scale
        try {
          animatorRefs.current.get(debt.id)?.stopAnimation(true)
        } catch {
          // Already released by the renderer.
        }
        try {
          const animator = view.animateSpring(motion.surfaceEnter, 0.9, () => {
            view.setTranslation(0, translateY, 0)
            view.setScale(scale, scale, 1)
          })
          animatorRefs.current.set(debt.id, animator)
          animator.startAnimation()
        } catch {
          try {
            view.setTranslation(0, translateY, 0)
            view.setScale(scale, scale, 1)
          } catch {
            // Already released by the renderer.
          }
        }
      }
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
      settleTimerRef.current = setTimeout(
        () => {
          settleTimerRef.current = null
          animatingRef.current = false
          progressRef.current = 0
          const reached = clampIndex(stepIndex, countRef.current)
          settledRef.current = reached
          setSettledIndex(reached)
          if (reached === clampIndex(externalRef.current, countRef.current)) {
            onActiveIndexChangeRef.current(reached)
          }
        },
        motion.surfaceEnter * 1000 + 80,
      )
    },
    [motion.surfaceEnter],
  )

  // External index changes (dots / peek taps): remember the target even
  // mid-animation; the first step starts here when idle.
  useLayoutEffect(() => {
    externalRef.current = clampIndex(activeIndex, countRef.current)
    setZFront(externalRef.current)
    if (
      !draggingRef.current &&
      !animatingRef.current &&
      externalRef.current !== settledRef.current
    ) {
      settleTo(externalRef.current)
    }
  }, [activeIndex, settleTo, setZFront])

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
    applyWindow(draggingRef.current ? progressRef.current : 0, settledRef.current)
    const pending = clampIndex(externalRef.current, countRef.current)
    if (!draggingRef.current && pending === settledRef.current) setZFront(settledRef.current)
    if (!draggingRef.current && !animatingRef.current && pending !== settledRef.current) {
      settleTo(pending)
    }
  }, [settledIndex, count, zFrontIndex, applyWindow, settleTo, setZFront])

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
          setZFront(settledRef.current)
          settleTo(settledRef.current)
          return
        }
        if (recognizer.state === GestureRecognizerState.Began) {
          if (settleTimerRef.current) {
            clearTimeout(settleTimerRef.current)
            settleTimerRef.current = null
          }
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
          setZFront(target)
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
      onActiveIndexChangeRef.current(clampIndex(settledRef.current - 1, countRef.current))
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
  const prevDebt = active > 0 ? debts[active - 1] : undefined
  const nextDebt = active < count - 1 ? debts[active + 1] : undefined

  useAccessibility(
    topZoneRef,
    prevDebt ? `Tarjeta anterior: ${prevDebt.name}` : undefined,
    'button',
    true,
    false,
    () => {
      if (animatingRef.current || draggingRef.current) return
      onActiveIndexChangeRef.current(clampIndex(settledRef.current - 1, countRef.current))
    },
  )
  useAccessibility(
    bottomZoneRef,
    nextDebt ? `Tarjeta siguiente: ${nextDebt.name}` : undefined,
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
  if (active > 0) windowIndices.push(active - 1)
  if (active < count - 1) windowIndices.push(active + 1)
  windowIndices.push(active)
  // Deck order (back -> front): neighbours first, settled card above them,
  // z-front card (entering one mid-drag) last.
  const zPriority = (index: number) => (index === zFront ? 2 : index === active ? 1 : 0)
  windowIndices.sort((a, b) => zPriority(a) - zPriority(b))

  const containerHeight = DEBT_CARD_HEIGHT + DEBT_CARD_PEEK * 2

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
            ref={(node: ViewRef | null) => {
              if (node) wrapperRefs.current.set(debt.id, node)
              else {
                wrapperRefs.current.delete(debt.id)
                animatorRefs.current.delete(debt.id)
              }
            }}
            isUserInteractionEnabled={isFront}
            layout={{
              position: 'absolute',
              top: DEBT_CARD_PEEK,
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
      {prevDebt ? (
        <View
          ref={topZoneRef}
          gestureRecognizers={topTapGestureRecognizers}
          isUserInteractionEnabled
          layout={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: DEBT_CARD_PEEK,
          }}
        />
      ) : null}
      {nextDebt ? (
        <View
          ref={bottomZoneRef}
          gestureRecognizers={bottomTapGestureRecognizers}
          isUserInteractionEnabled
          layout={{
            position: 'absolute',
            top: DEBT_CARD_HEIGHT + DEBT_CARD_PEEK,
            left: 0,
            right: 0,
            height: DEBT_CARD_PEEK,
          }}
        />
      ) : null}
    </View>
  )
}
