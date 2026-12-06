import { View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef } from 'react'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import {
  PROJECTION_SPARKLINE_HEIGHT,
  projectionSparklineBars,
  type SparklineBar,
} from './projectionSparklineGeometry'

export { PROJECTION_SPARKLINE_HEIGHT } from './projectionSparklineGeometry'

export interface ProjectionSparklineProps {
  points: ReadonlyArray<{ dateISO: string; total: number }>
  height?: number
}

/** Compact native bar sparkline for a projection, without gestures or Canvas. */
export function ProjectionSparkline({
  points,
  height = PROJECTION_SPARKLINE_HEIGHT,
}: ProjectionSparklineProps) {
  const { colors, radii, spacing } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const chartHeight =
    Number.isFinite(height) && height > 0
      ? Math.max(48, Math.round(height))
      : PROJECTION_SPARKLINE_HEIGHT

  const bars = useMemo(() => projectionSparklineBars(points, chartHeight), [points, chartHeight])
  const first = bars[0]
  const last = bars[bars.length - 1]
  const lowest = bars.reduce<SparklineBar | undefined>(
    (best, bar) => (best === undefined || bar.total < best.total ? bar : best),
    undefined,
  )

  useAccessibility(
    summaryRef,
    first && last && lowest
      ? [
          'Minigráfica de la proyección',
          `de ${formatCOP(first.total)} el ${formatSpanishDate(first.dateISO, 'short')}`,
          `a ${formatCOP(last.total)} el ${formatSpanishDate(last.dateISO, 'short')}`,
          `mínimo ${formatCOP(lowest.total)} el ${formatSpanishDate(lowest.dateISO, 'short')}`,
        ].join(' ')
      : undefined,
    'text',
    true,
    false,
    () => {},
  )

  if (bars.length === 0) return null

  return (
    <View ref={summaryRef} layout={{ width: '100%' }}>
      <View
        layout={{
          width: '100%',
          height: chartHeight,
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: spacing.xxs,
        }}
      >
        {bars.map((bar) => (
          <View
            key={bar.dateISO}
            layout={{ flex: 1, height: bar.height }}
            style={{
              background: bar.negative ? colors.error : colors.primary,
              cornerRadius: radii.sm,
              opacity: 0.85,
            }}
          />
        ))}
      </View>
    </View>
  )
}
