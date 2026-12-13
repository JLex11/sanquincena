import { View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { useTheme } from '../../theme/tokens'

/** Preserve the original sheet gaps when its children occupy a single column. */
export function SimulationColumns({ first, second }: { first: ReactNode; second: ReactNode }) {
  const { supportsColumns, usableWidth } = useAdaptiveLayout()
  const { spacing, fontScale } = useTheme()
  const split =
    supportsColumns && Math.min(880, usableWidth) - spacing.pageMargin * 2 >= 640 * fontScale
  const panel = { gap: spacing.lg, ...(split ? { flex: 1 } : {}) }
  return (
    <View
      layout={{ flexDirection: split ? 'row' : 'column', gap: split ? spacing.xl : spacing.lg }}
    >
      <View layout={panel}>{first}</View>
      <View layout={panel}>{second}</View>
    </View>
  )
}
