import { View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useTheme } from '../../theme/tokens'

/** Keep the fields mounted while the sheet switches between rows and columns. */
export function PayrollColumns({
  first,
  second,
  reverse = false,
}: {
  first: ReactNode
  second: ReactNode
  reverse?: boolean
}) {
  const { supportsColumns, contentWidth } = useAdaptiveLayout()
  const { spacing, fontScale } = useTheme()
  const split = supportsColumns && Math.min(contentWidth, 880) >= 720 * fontScale
  const column = { gap: spacing.lg, ...(split ? { flex: 1 } : {}) }
  return (
    <View
      layout={{
        gap: spacing.lg,
        flexDirection: split ? (reverse ? 'row-reverse' : 'row') : 'column',
      }}
    >
      <View layout={column}>{first}</View>
      <View layout={column}>{second}</View>
    </View>
  )
}
