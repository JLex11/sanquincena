import { View, type ViewRef } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '../../theme/tokens'
import { Badge, type BadgeProps } from './Badge'
import { useValuePulse } from './useValuePulse'

export interface AnimatedBadgeProps extends BadgeProps {
  /**
   * The badge fades and scales in when this becomes true and out when it becomes
   * false. Render the badge always; toggling the element itself skips the exit.
   */
  visible?: boolean
  /** Pulses the badge when this value changes while it is visible. */
  pulseValue?: unknown
  /** Also animates the entrance on the first mount. Off so recycled rows stay quiet. */
  enterOnMount?: boolean
}

const ENTER_SCALE = 0.82
const EXIT_SCALE = 0.8
const PULSE_SCALE = 1.12
/** Animation plus one frame, matching the surface exit convention. */
const EXIT_MARGIN_MS = 30

/**
 * Badge with an entrance, an exit that survives one render, and an optional
 * value pulse. Use it for counts and statuses that appear in place.
 */
export function AnimatedBadge({
  visible = true,
  pulseValue,
  enterOnMount = false,
  ...badgeProps
}: AnimatedBadgeProps) {
  const { motion } = useTheme()
  const [mounted, setMounted] = useState(visible)
  const viewRef = useRef<ViewRef | null>(null)
  const enteredRef = useRef(false)
  const exitingRef = useRef(false)
  // True when the badge mounts because it became visible, not because the screen painted.
  const appearingRef = useRef(false)
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // The pulse needs the badge already at rest, so an appearing badge only plays
  // its entrance. The hook runs before the transition effect below and still
  // records the value it skipped.
  useValuePulse(viewRef, {
    value: pulseValue,
    peakScale: PULSE_SCALE,
    enabled: mounted && visible && enteredRef.current,
  })

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) clearTimeout(exitTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    const view = viewRef.current

    if (!visible) {
      if (!mounted || !view) return
      exitingRef.current = true
      enteredRef.current = false
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setScale(EXIT_SCALE, EXIT_SCALE, 1)
          view.opacity = 0
        })
        .startAnimation()
      exitTimerRef.current = setTimeout(
        () => {
          exitTimerRef.current = null
          exitingRef.current = false
          setMounted(false)
        },
        motion.surfaceExit * 1000 + EXIT_MARGIN_MS,
      )
      return
    }

    if (exitTimerRef.current !== null) {
      clearTimeout(exitTimerRef.current)
      exitTimerRef.current = null
    }

    if (!mounted) {
      appearingRef.current = true
      setMounted(true)
      return
    }

    if (!view) return

    if (!enteredRef.current) {
      enteredRef.current = true
      // A re-entry while the exit runs must continue from the current state.
      if (exitingRef.current) {
        exitingRef.current = false
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
            view.opacity = 1
          })
          .startAnimation()
        return
      }
      const appearing = appearingRef.current
      appearingRef.current = false
      if (!appearing && !enterOnMount) return
      view.opacity = 0
      view.setScale(ENTER_SCALE, ENTER_SCALE, 1)
      view
        .animateSpring(motion.stateChange, 0.85, () => {
          view.setScale(1, 1, 1)
          view.opacity = 1
        })
        .startAnimation()
      return
    }
  }, [enterOnMount, mounted, motion.curve, motion.stateChange, motion.surfaceExit, visible])

  if (!mounted) return null

  return (
    <View ref={viewRef}>
      <Badge {...badgeProps} />
    </View>
  )
}
