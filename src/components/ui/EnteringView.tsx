import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { type LayoutProps, useTheme } from '../../theme/tokens'

export interface EnteringViewProps {
  children: ReactNode
  offsetY?: number
  layout?: LayoutProps
}

/** Fades and lifts its content once, when the surface mounts. */
export function EnteringView({ children, offsetY = 6, layout }: EnteringViewProps) {
  const { motion } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.opacity = 0
    view.setTranslation(0, offsetY, 0)
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [motion.curve, motion.surfaceEnter, offsetY])

  return (
    <View ref={viewRef} layout={layout}>
      {children}
    </View>
  )
}
