import { View } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type LayoutProps, useTheme } from '../../theme/tokens'

export interface ProgressBarProps {
  /** 0..1. Values outside the range are clamped. */
  value: number
  height?: number
  tone?: 'primary' | 'warning' | 'error'
  /** Animates later changes in place. Off for continuous drags. Defaults to true. */
  animated?: boolean
  layout?: LayoutProps
}

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

/** Thin progress track shared by goals and budgets. */
export function ProgressBar({
  value,
  height = 6,
  tone = 'primary',
  animated = true,
  layout,
}: ProgressBarProps) {
  const { colors, radii, motion } = useTheme()
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
  const color =
    tone === 'error' ? colors.error : tone === 'warning' ? colors.warning : colors.primary

  const [display, setDisplay] = useState(safeValue)
  const displayRef = useRef(safeValue)
  const frameRef = useRef<number | null>(null)
  const mountedRef = useRef(false)

  useLayoutEffect(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    if (!mountedRef.current || !animated) {
      mountedRef.current = true
      displayRef.current = safeValue
      setDisplay(safeValue)
      return
    }
    const from = displayRef.current
    if (Math.abs(safeValue - from) < 0.0005) {
      if (from !== safeValue) {
        displayRef.current = safeValue
        setDisplay(safeValue)
      }
      return
    }
    const durationMs = Math.max(1, motion.stateChange * 1000)
    const start = Date.now()
    const step = () => {
      const progress = Math.min(1, (Date.now() - start) / durationMs)
      const next = from + (safeValue - from) * easeOutCubic(progress)
      displayRef.current = next
      setDisplay(next)
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step)
      } else {
        frameRef.current = null
        displayRef.current = safeValue
        setDisplay(safeValue)
      }
    }
    frameRef.current = requestAnimationFrame(step)
  }, [animated, motion.stateChange, safeValue])

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [])

  return (
    <View
      layout={{ width: '100%', height, overflow: 'hidden', ...layout }}
      style={{ background: colors.outlineVariant, cornerRadius: radii.full }}
    >
      <View
        layout={{ width: `${display * 100}%`, height }}
        style={{ background: color, cornerRadius: radii.full }}
      />
    </View>
  )
}
