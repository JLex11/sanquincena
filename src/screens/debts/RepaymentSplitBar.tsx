import { View } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '../../theme/tokens'

export interface RepaymentSplitBarProps {
  /** Share of the next installment that pays principal, from 0 to 1. */
  capitalShare: number
  /** Paints the interest segment as an error when the installment does not cover interest. */
  negative?: boolean
}

const BAR_HEIGHT = 6
const SHARE_EPSILON = 0.0005

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

/**
 * Split of the next installment between principal and interest. The share grows
 * on mount and retargets after a payment; only this bar re-renders per frame.
 */
export function RepaymentSplitBar({ capitalShare, negative = false }: RepaymentSplitBarProps) {
  const { colors, motion, radii } = useTheme()
  const target = Number.isFinite(capitalShare) ? Math.min(1, Math.max(0, capitalShare)) : 0

  const [share, setShare] = useState(0)
  const shareRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  const hasAnimatedRef = useRef(false)

  useLayoutEffect(() => {
    const from = shareRef.current
    if (Math.abs(target - from) < SHARE_EPSILON) return
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    const initial = !hasAnimatedRef.current
    hasAnimatedRef.current = true
    const durationMs = Math.max(1, (initial ? motion.surfaceEnter : motion.stateChange) * 1000)
    const start = Date.now()
    const step = () => {
      const progress = Math.min(1, (Date.now() - start) / durationMs)
      const next = from + (target - from) * easeOutCubic(progress)
      shareRef.current = next
      setShare(next)
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(step)
        return
      }
      frameRef.current = null
      shareRef.current = target
      setShare(target)
    }
    frameRef.current = requestAnimationFrame(step)
  }, [motion.stateChange, motion.surfaceEnter, target])

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    }
  }, [])

  // Rounded to two decimals so the layout string stays stable between frames.
  const capitalWidth = `${Math.round(share * 10000) / 100}%` as const

  return (
    <View
      layout={{
        flexDirection: 'row',
        height: BAR_HEIGHT,
        width: '100%',
        overflow: 'hidden',
      }}
      style={{ background: colors.surfaceContainerHigh, cornerRadius: radii.full }}
    >
      <View
        layout={{ width: capitalWidth, height: BAR_HEIGHT }}
        style={{ background: colors.primary }}
      />
      <View
        layout={{ flex: 1, height: BAR_HEIGHT }}
        style={{ background: negative ? colors.error : colors.tertiary }}
      />
    </View>
  )
}
