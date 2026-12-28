import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { useTheme } from '../../../theme/tokens'

export function shouldAnimateTurnEntrance(
  id: string,
  enabled: boolean,
  seenIds: ReadonlySet<string>,
): boolean {
  return enabled && !seenIds.has(id)
}

export interface TurnEntranceProps {
  id: string
  enabled: boolean
  seenIds: Set<string>
  offsetY?: number
  duration?: number
  children: ReactNode
}

/** Fades and lifts a conversation turn once; recycled or restored turns stay settled. */
export function TurnEntrance({
  id,
  enabled,
  seenIds,
  offsetY = 8,
  duration,
  children,
}: TurnEntranceProps) {
  const { motion, reducedMotion } = useTheme()
  const viewRef = useRef<ViewRef | null>(null)

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (!shouldAnimateTurnEntrance(id, enabled, seenIds) || reducedMotion) {
      view.opacity = 1
      view.setTranslation(0, 0, 0)
      return
    }
    seenIds.add(id)
    view.opacity = 0
    view.setTranslation(0, offsetY, 0)
    view
      .animate(duration ?? motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [duration, enabled, id, motion.curve, motion.surfaceEnter, offsetY, reducedMotion, seenIds])

  return <View ref={viewRef}>{children}</View>
}
