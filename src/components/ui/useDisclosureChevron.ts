import type { ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../theme/tokens'

/**
 * Rotates a chevron between pointing down (closed) and up (open) with the same
 * spring/ease pair as the FAB icon and the anchored menus.
 */
export function useDisclosureChevron(viewRef: RefObject<ViewRef | null>, expanded: boolean) {
  const { motion } = useTheme()
  const firstRenderRef = useRef(true)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    const target = expanded ? -90 : 90
    if (firstRenderRef.current) {
      firstRenderRef.current = false
      view.setRotation(target)
      return
    }
    if (view.rotation === target) return
    view
      .animate(expanded ? motion.surfaceEnter : motion.surfaceExit, motion.curve, () => {
        view.setRotation(target)
      })
      .startAnimation()
  }, [expanded, motion.curve, motion.surfaceEnter, motion.surfaceExit, viewRef])
}
