import { AnimationCurve, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../theme/tokens'

export interface ValuePulseOptions {
  /** Observed value; a pulse runs only when it changes after the first render. */
  value: unknown
  /** Peak scale of the pulse. */
  peakScale?: number
  /** Stops the pulse without changing the observed value. */
  enabled?: boolean
}

/**
 * Pulses a view once when a value changes, to acknowledge data that updates in
 * place. It never animates on the first render, so recycled rows stay quiet.
 *
 * Do not combine it with `usePressFeedback` on the same view: both write scale.
 */
export function useValuePulse(
  viewRef: RefObject<ViewRef | null>,
  { value, peakScale = 1.06, enabled = true }: ValuePulseOptions,
) {
  const { motion } = useTheme()
  const previousRef = useRef(value)

  useLayoutEffect(() => {
    const previous = previousRef.current
    previousRef.current = value
    if (!enabled || previous === value) return
    const view = viewRef.current
    if (!view) return

    view
      .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
        view.setScale(peakScale, peakScale, 1)
      })
      .startAnimation()
    view
      .animateSpring(motion.stateChange, 0.85, () => {
        view.setScale(1, 1, 1)
      })
      .startAnimation(motion.stateChange * 0.5)
  }, [enabled, motion.stateChange, peakScale, value, viewRef])
}
