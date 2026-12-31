import type { ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../theme/tokens'

/** Reveal the exact amount immediately. Never interpolate an intermediate balance. */
export function useAmountTransition(
  ref: RefObject<ViewRef | null>,
  amount: number,
  enabled = true,
) {
  const { motion, reducedMotion, spacing } = useTheme()
  const previous = useRef(amount)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = amount
    const view = ref.current
    if (!view || !enabled || reducedMotion || from === amount) return
    const reset = () => {
      view.opacity = 1
      view.setTranslation(0, 0, 0)
    }
    view.opacity = 0.78
    view.setTranslation(0, amount > from ? spacing.xs : -spacing.xs, 0)
    const reveal = view.animate(motion.surfaceEnter, motion.curve, reset)
    reveal.startAnimation()
    return () => {
      reveal.stopAnimation(true)
      reset()
    }
  }, [amount, enabled, motion, reducedMotion, ref, spacing.xs])
}
