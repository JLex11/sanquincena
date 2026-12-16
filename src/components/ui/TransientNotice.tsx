import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { Button } from './Button'

/** Animation plus one frame, matching the surface exit convention. */
const EXIT_MARGIN_MS = 30

export interface TransientNoticeProps {
  /** Keeps the surface mounted while it animates out, then unmounts it. */
  visible: boolean
  message: string
  actionLabel?: string
  onAction?: () => void
  onClosed?: () => void
  maxWidth?: number
  layout?: LayoutProps
}

/**
 * Floating confirmation banner that survives its exit with a short ease-out.
 * The owner owns the lifetime of the message (for example an undo window).
 */
export function TransientNotice({
  visible,
  message,
  actionLabel,
  onAction,
  onClosed,
  maxWidth = 440,
  layout,
}: TransientNoticeProps) {
  const { colors, spacing, radii, typography, motion } = useTheme()
  const [mounted, setMounted] = useState(visible)
  const viewRef = useRef<ViewRef | null>(null)
  const enteredRef = useRef(false)
  const exitingRef = useRef(false)
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onClosedRef = useRef(onClosed)
  onClosedRef.current = onClosed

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
          view.setTranslation(0, spacing.xs, 0)
          view.opacity = 0
        })
        .startAnimation()
      exitTimerRef.current = setTimeout(
        () => {
          exitTimerRef.current = null
          exitingRef.current = false
          setMounted(false)
          onClosedRef.current?.()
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
      setMounted(true)
      return
    }

    if (!view) return

    if (!enteredRef.current) {
      enteredRef.current = true
      if (exitingRef.current) {
        exitingRef.current = false
        view
          .animateSpring(motion.surfaceEnter, 0.82, () => {
            view.setTranslation(0, 0, 0)
            view.opacity = 1
          })
          .startAnimation()
        return
      }
      view.opacity = 0
      view.setTranslation(0, spacing.xs, 0)
      view
        .animateSpring(motion.surfaceEnter, 0.82, () => {
          view.setTranslation(0, 0, 0)
          view.opacity = 1
        })
        .startAnimation()
    }
  }, [mounted, visible, motion.curve, motion.surfaceEnter, motion.surfaceExit, spacing.xs])

  if (!mounted) return null

  return (
    <View
      ref={viewRef}
      layout={{
        width: '100%',
        maxWidth,
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: spacing.md,
        paddingRight: actionLabel && onAction ? spacing.sm : spacing.md,
        ...layout,
      }}
      style={{ background: colors.primaryContainer, cornerRadius: radii.lg }}
    >
      <Text {...typography.bodyMd} color={colors.onPrimaryContainer} layout={{ flex: 1 }}>
        {message}
      </Text>
      {actionLabel && onAction ? (
        <Button
          title={actionLabel}
          variant="ghost"
          size="sm"
          layout={{ minHeight: 44 }}
          onPress={onAction}
        />
      ) : null}
    </View>
  )
}
