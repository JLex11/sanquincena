import { View } from 'nitro-ui-renderer'
import { memo } from 'react'
import { useTheme } from '../../theme/tokens'

export interface RepaymentSplitBarProps {
  /** Share of the next installment that pays principal, from 0 to 1. */
  capitalShare: number
  /** Paints the interest segment as an error when the installment does not cover interest. */
  negative?: boolean
}

const BAR_HEIGHT = 6

/**
 * Split of the next installment between principal and interest. The bar paints
 * its final share directly: mounting one bar per debt used to schedule a
 * parallel rAF + setState loop per bar (60 commits/s each), and the split is a
 * plain proportion, so there is no motion worth animating per frame.
 */
export const RepaymentSplitBar = memo(function RepaymentSplitBar({
  capitalShare,
  negative = false,
}: RepaymentSplitBarProps) {
  const { colors, radii } = useTheme()
  const target = Number.isFinite(capitalShare) ? Math.min(1, Math.max(0, capitalShare)) : 0

  // Rounded to two decimals so the layout string stays stable between renders.
  const capitalWidth = `${Math.round(target * 10000) / 100}%` as const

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
})
