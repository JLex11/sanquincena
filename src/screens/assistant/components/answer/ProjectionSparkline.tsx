import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useEffect, useMemo, useRef } from 'react'
import { registerSidebarExclusion } from '../../../../components/ui/sidebarGestureExclusion'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { formatCOP, formatSpanishDate } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import {
  PROJECTION_SPARKLINE_HEIGHT,
  projectionSparklineBars,
  type SparklineBar,
  sparklineIndexForX,
} from './projectionSparklineGeometry'

export { PROJECTION_SPARKLINE_HEIGHT } from './projectionSparklineGeometry'

/** Non-selected bars recede like the rest of the app's charts. */
const DIMMED_OPACITY = 0.38

export interface ProjectionSparklineProps {
  points: ReadonlyArray<{ dateISO: string; total: number }>
  height?: number
  /** Liquidity floor used to highlight at-risk bars in warning tone. */
  floor?: number
  selectedDateISO?: string
  onSelectPoint?: (dateISO: string | undefined) => void
}

const SparklineBarItem = memo(function SparklineBarItem({
  bar,
  chartHeight,
  background,
  cornerRadius,
  opacity,
  interactive,
  selected,
  showMarker,
  onToggle,
}: {
  bar: SparklineBar
  chartHeight: number
  background: string
  cornerRadius: number
  opacity: number
  interactive: boolean
  selected: boolean
  showMarker: boolean
  onToggle: (dateISO: string) => void
}) {
  const { colors, radii, spacing } = useTheme()
  const onToggleRef = useRef(onToggle)
  onToggleRef.current = onToggle

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => onToggleRef.current(bar.dateISO)
    return recognizer
  }, [bar.dateISO])

  useEffect(() => () => tap.dispose(), [tap])

  return (
    <View
      isUserInteractionEnabled={interactive}
      gestureRecognizers={interactive ? [tap] : undefined}
      layout={{
        flex: 1,
        height: chartHeight,
        justifyContent: 'flex-end',
        gap: showMarker ? spacing.xs : 0,
      }}
    >
      <View
        isUserInteractionEnabled={false}
        layout={{ width: '100%', height: bar.height }}
        style={{ background, cornerRadius, opacity }}
      />
      {showMarker ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            height: spacing.xs,
            width: selected ? '72%' : spacing.xs,
            maxWidth: spacing.xl,
          }}
          style={{ background: selected ? colors.onSurface : undefined, cornerRadius: radii.full }}
        />
      ) : null}
    </View>
  )
})

/** Compact native bar sparkline for a projection with optional tap/scrub inspection. */
export function ProjectionSparkline({
  points,
  height = PROJECTION_SPARKLINE_HEIGHT,
  floor = 0,
  selectedDateISO,
  onSelectPoint,
}: ProjectionSparklineProps) {
  const { colors, radii, spacing } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const chartHeight =
    Number.isFinite(height) && height > 0
      ? Math.max(48, Math.round(height))
      : PROJECTION_SPARKLINE_HEIGHT

  const bars = useMemo(
    () => projectionSparklineBars(points, chartHeight, floor),
    [points, chartHeight, floor],
  )
  const interactive = onSelectPoint !== undefined && bars.length > 0
  const latest = useRef({ bars, selectedDateISO, onSelectPoint, interactive })
  latest.current = { bars, selectedDateISO, onSelectPoint, interactive }

  const handleToggle = useMemo(
    () => (dateISO: string) => {
      const { selectedDateISO: currentSelected, onSelectPoint: cb } = latest.current
      cb?.(dateISO === currentSelected ? undefined : dateISO)
    },
    [],
  )

  const pan = useMemo(() => {
    const recognizer = new PanGestureRecognizer()
    recognizer.gestureRecognizerShouldBegin = (gesture, view) => {
      if (!latest.current.interactive) return false
      const { x, y } = gesture.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    recognizer.onPan = (gesture, view) => {
      const {
        bars: currentBars,
        selectedDateISO: currentSelected,
        onSelectPoint: cb,
      } = latest.current
      if (!cb) return
      if (
        gesture.state !== GestureRecognizerState.Began &&
        gesture.state !== GestureRecognizerState.Changed
      ) {
        return
      }
      const index = sparklineIndexForX(
        gesture.locationInAttachedView().x,
        view.getFrame().width,
        currentBars.length,
      )
      if (index === null) return
      const dateISO = currentBars[index]?.dateISO
      if (dateISO && dateISO !== currentSelected) cb(dateISO)
    }
    return recognizer
  }, [])

  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => {
    if (!interactive) return
    return registerSidebarExclusion(() => summaryRef.current)
  }, [interactive])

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
    <View
      ref={summaryRef}
      isUserInteractionEnabled={interactive}
      gestureRecognizers={interactive ? [pan] : undefined}
      layout={{
        width: '100%',
        height: chartHeight,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: spacing.xxs,
      }}
    >
      {bars.map((bar) => {
        const isSelected = selectedDateISO !== undefined && bar.dateISO === selectedDateISO
        const isDimmed = selectedDateISO !== undefined && !isSelected
        const background = bar.negative
          ? colors.error
          : bar.belowFloor
            ? colors.warning
            : colors.primary
        return (
          <SparklineBarItem
            key={bar.dateISO}
            bar={bar}
            chartHeight={chartHeight}
            background={background}
            cornerRadius={radii.sm}
            opacity={isDimmed ? DIMMED_OPACITY : 1}
            interactive={interactive}
            selected={isSelected}
            showMarker={interactive}
            onToggle={handleToggle}
          />
        )
      })}
    </View>
  )
}
