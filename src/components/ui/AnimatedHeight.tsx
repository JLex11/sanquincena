import { View } from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '../../theme/tokens'

const HEIGHT_EPSILON = 0.5

export interface AnimatedHeightProps {
  /** Deterministic content height, computed from the theme tokens. */
  targetHeight: number
  /** Use the target as an upper bound while opening, then let wrapped rows size naturally. */
  fitContent?: boolean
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
  fitContent = false,
  closing,
  onSettled,
  children,
}: AnimatedHeightProps) {
  const { motion, reducedMotion } = useTheme()
  const heightRef = useRef(0)
  const targetHeightRef = useRef(0)
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  const [height, setHeight] = useState(reducedMotion ? targetHeight : 0)

  useLayoutEffect(() => {
    const from = heightRef.current
    const opening = targetHeightRef.current === 0
    targetHeightRef.current = targetHeight
    const settle = () => {
      heightRef.current = targetHeight
      setHeight(targetHeight)
      onSettledRef.current?.()
    }
    const distance = targetHeight - from
    const seconds = closing
      ? motion.surfaceExit
      : opening
        ? motion.surfaceEnter
        : motion.stateChange
    if (reducedMotion || seconds === 0 || Math.abs(distance) < HEIGHT_EPSILON) {
      settle()
      return
    }
    // Retarget from the last visible height, including when a tap reverses a close.
    const start = performance.now()
    const step = () => {
      const t = (performance.now() - start) / (seconds * 1000)
      if (t >= 1) {
        settle()
        return
      }
      const next = from + distance * (1 - (1 - t) ** 3)
      if (Math.abs(next - heightRef.current) >= HEIGHT_EPSILON) {
        heightRef.current = next
        setHeight(next)
      }
      frame = requestAnimationFrame(step)
    }
    let frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [
    closing,
    motion.stateChange,
    motion.surfaceEnter,
    motion.surfaceExit,
    reducedMotion,
    targetHeight,
  ])

  return (
    <View
      layout={{
        ...(fitContent
          ? { maxHeight: !closing && height === targetHeight ? undefined : height }
          : { height }),
        overflow: 'hidden',
      }}
    >
      <View layout={{ flexShrink: 0 }}>{children}</View>
    </View>
  )
}
