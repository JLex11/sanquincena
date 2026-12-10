import { View } from 'nitro-ui-renderer'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '../../theme/tokens'

const HEIGHT_EPSILON = 0.5

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

export interface AnimatedHeightProps {
  /** Deterministic content height, computed from the theme tokens. */
  targetHeight: number
  /** Collapses to 0 and notifies when the exit animation settles. */
  closing: boolean
  onSettled?: () => void
  children: ReactNode
}

/**
 * Collapsible height driven by layout updates, not by transforms: the card and
 * everything below it must reflow. The target is computed by the caller instead
 * of measured because some renderers do not measure a child inside a collapsed
 * container; the content stays in flow with flexShrink 0 and is clipped.
 * Shared by DayMovementsPanel (motion.md §4.7) and the Hoy hero breakdown.
 */
export function AnimatedHeight({
  targetHeight,
  closing,
  onSettled,
  children,
}: AnimatedHeightProps) {
  const { motion } = useTheme()
  const heightRef = useRef(0)
  const targetHeightRef = useRef(0)
  const hasOpenedRef = useRef(false)
  const frameRef = useRef<number | null>(null)
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  const [height, setHeight] = useState(0)

  const animateTo = useCallback(
    (target: number, initial: boolean, exit: boolean) => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      const from = heightRef.current
      if (Math.abs(target - from) < HEIGHT_EPSILON) {
        if (from !== target) {
          heightRef.current = target
          setHeight(target)
        }
        if (target === 0) onSettledRef.current?.()
        return
      }

      const durationMs = Math.max(
        1,
        (exit ? motion.surfaceExit : initial ? motion.surfaceEnter : motion.stateChange) * 1000,
      )
      const start = Date.now()
      const step = () => {
        const progress = Math.min(1, (Date.now() - start) / durationMs)
        const next = from + (target - from) * easeOutCubic(progress)
        heightRef.current = next
        setHeight(next)
        if (progress < 1) {
          frameRef.current = requestAnimationFrame(step)
        } else {
          frameRef.current = null
          heightRef.current = target
          setHeight(target)
          onSettledRef.current?.()
        }
      }
      frameRef.current = requestAnimationFrame(step)
    },
    [motion.stateChange, motion.surfaceEnter, motion.surfaceExit],
  )

  useLayoutEffect(() => {
    if (Math.abs(targetHeight - targetHeightRef.current) < HEIGHT_EPSILON) {
      // Closing before the panel ever grew: settle immediately so it unmounts.
      if (closing && targetHeight === 0) onSettledRef.current?.()
      return
    }
    if (closing) hasOpenedRef.current = false
    const initial = !hasOpenedRef.current
    hasOpenedRef.current = true
    targetHeightRef.current = targetHeight
    animateTo(targetHeight, initial, closing)
  }, [animateTo, closing, targetHeight])

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [])

  return (
    <View layout={{ height, overflow: 'hidden' }}>
      <View layout={{ flexShrink: 0 }}>{children}</View>
    </View>
  )
}
