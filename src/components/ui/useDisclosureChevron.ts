import type { ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../theme/tokens'

/**
 * Rotates a chevron between pointing down (closed) and up (open) with the same
 * spring/ease pair as the FAB icon and the anchored menus.
 */
export function useDisclosureChevron(viewRef: RefObject<ViewRef | null>, expanded: boolean) {
  const { motion, reducedMotion } = useTheme()
  const firstRenderRef = useRef(true)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    const target = expanded ? -90 : 90
    if (firstRenderRef.current || reducedMotion) {
      firstRenderRef.current = false
      view.setRotation(target)
      return
    }
    if (view.rotation === target) return
    const turn = view.animate(
      expanded ? motion.surfaceEnter : motion.surfaceExit,
      motion.curve,
      () => {
        view.setRotation(target)
      },
    )
    turn.startAnimation()
    return () => turn.stopAnimation(true)
  }, [expanded, motion.curve, motion.surfaceEnter, motion.surfaceExit, reducedMotion, viewRef])
}
