import { TapGestureRecognizer, View, type ViewRef } from 'nitro-ui-renderer'
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type LayoutProps, useTheme, type ViewStyleProps } from '../../theme/tokens'

/** Delay between consecutive rows, matching the quick-add menu. */
export const POPUP_MENU_ROW_STAGGER = 0.018

const UNMOUNT_GRACE_MS = 30

/**
 * Corner of the surface that sits closest to its trigger. The surface grows
 * from there: `top-right` for a menu that hangs below a trigger on the right.
 */
export type PopupMenuOrigin = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

function originOffset(origin: PopupMenuOrigin, distance: number): { x: number; y: number } {
  const x = origin === 'top-right' || origin === 'bottom-right' ? distance : -distance
  const y = origin === 'top-left' || origin === 'top-right' ? -distance : distance
  return { x, y }
}

export interface PopupMenuProps {
  /** Keeps the surface mounted while it animates out, then unmounts it. */
  open: boolean
  /** Runs after the exit animation, when the surface is unmounted. */
  onClosed?: () => void
  /** Edge the surface grows from. Defaults to `top-right`. */
  origin?: PopupMenuOrigin
  /** Depth kept while the surface animates, above its scrim. */
  translateZ?: number
  layout: LayoutProps
  style?: ViewStyleProps
  children: ReactNode
}

/**
 * Floating menu surface with the quick-add menu motion: it springs in from the
 * trigger, and scales and slides back toward it on close. Children that call
 * `useMenuRowEntrance` stagger in after the surface appears.
 */
export function PopupMenu({
  open,
  origin = 'top-right',
  translateZ = 0,
  layout,
  style,
  children,
  onClosed,
}: PopupMenuProps) {
  const { motion } = useTheme()
  const [mounted, setMounted] = useState(open)
  const surfaceRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed
  const enter = originOffset(origin, 18)
  const exit = originOffset(origin, 12)

  useEffect(() => {
    if (!open) return
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMounted(true)
  }, [open])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    if (!mounted || !open) return
    const view = surfaceRef.current
    if (!view) return
    view.setScale(0.88, 0.88, 1)
    view.setTranslation(enter.x, enter.y, translateZ)
    view.opacity = 0
    view
      .animateSpring(motion.surfaceEnter, 0.82, () => {
        view.setScale(1, 1, 1)
        view.setTranslation(0, 0, translateZ)
        view.opacity = 1
      })
      .startAnimation()
  }, [enter.x, enter.y, mounted, open, motion.surfaceEnter, translateZ])

  useLayoutEffect(() => {
    if (!mounted || open) return
    const view = surfaceRef.current
    if (view) {
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.setScale(0.94, 0.94, 1)
          view.setTranslation(exit.x, exit.y, translateZ)
          view.opacity = 0
        })
        .startAnimation()
    }
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setMounted(false)
        onClosedRef.current?.()
      },
      motion.surfaceExit * 1000 + UNMOUNT_GRACE_MS,
    )
  }, [exit.x, exit.y, mounted, open, motion.curve, motion.surfaceExit, translateZ])

  if (!mounted) return null

  return (
    <View ref={surfaceRef} isUserInteractionEnabled layout={layout} style={style}>
      {children}
    </View>
  )
}

/** Fades and lifts a menu row in, delayed by its position. */
export function useMenuRowEntrance(viewRef: RefObject<ViewRef | null>, index: number) {
  const { motion } = useTheme()

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.opacity = 0
    view.setTranslation(0, 6, 0)
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation(index * POPUP_MENU_ROW_STAGGER)
  }, [index, motion.curve, motion.surfaceEnter, viewRef])
}

export interface PopupScrimProps {
  active: boolean
  onDismiss: () => void
}

/**
 * Dimming layer for anchored popup menus. It fades with the surface and stays
 * mounted until the exit animation ends, like the quick-add scrim.
 */
export function PopupScrim({ active, onDismiss }: PopupScrimProps) {
  const { isDark, motion } = useTheme()
  const [mounted, setMounted] = useState(active)
  const scrimRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [tap] = useState(() => new TapGestureRecognizer())
  const recognizers = useMemo(() => [tap], [tap])

  useEffect(() => {
    tap.onTap = onDismiss
  }, [onDismiss, tap])

  useEffect(() => {
    return () => {
      tap.dispose()
    }
  }, [tap])

  useEffect(() => {
    if (!active) return
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMounted(true)
  }, [active])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    if (!mounted || !active) return
    const view = scrimRef.current
    if (!view) return
    view.opacity = 0
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()
  }, [active, mounted, motion.curve, motion.surfaceEnter])

  useLayoutEffect(() => {
    if (!mounted || active) return
    const view = scrimRef.current
    if (view) {
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.opacity = 0
        })
        .startAnimation()
    }
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setMounted(false)
      },
      motion.surfaceExit * 1000 + UNMOUNT_GRACE_MS,
    )
  }, [active, mounted, motion.curve, motion.surfaceExit])

  if (!mounted) return null

  return (
    <View
      ref={scrimRef}
      gestureRecognizers={recognizers}
      isUserInteractionEnabled
      layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      style={{
        background: isDark ? '#00000040' : '#00000018',
        translateZ: 10,
      }}
    />
  )
}
