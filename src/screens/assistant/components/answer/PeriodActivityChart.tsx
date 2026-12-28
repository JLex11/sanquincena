import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { ChartColumn, ChartColumns } from '../../../../components/ChartColumns'
import { Button } from '../../../../components/ui'
import type {
  AnswerFilter,
  MovementActivity,
  MovementActivityBucket,
} from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { hapticSelection } from '../../../../native/haptics'
import { useTheme } from '../../../../theme/tokens'
import { AnswerDivider } from './answerParts'
import type { AnswerFilterHandler } from './types'

const PLOT_HEIGHT = 96
const BAR_MIN_HEIGHT = 3
const ZERO_BAR_OPACITY = 0.19
const DIMMED_OPACITY = 0.38

export interface PeriodActivityChartProps {
  activity: MovementActivity
  baseFilter: AnswerFilter
  kind?: 'income' | 'expense'
  onOpenFilter?: AnswerFilterHandler
}

function movementCountLabel(count: number): string {
  return count === 1 ? '1 mov.' : `${count} mov.`
}

function bucketAccessibleLabel(bucket: MovementActivityBucket, isSelected: boolean): string {
  const base = `${bucket.fullLabel}. ${formatCOP(bucket.amount)}. ${movementCountLabel(bucket.count)}`
  return isSelected ? `${base}. Seleccionado. Toca para ver todos` : base
}

/** Interactive period activity bars (day, week or month) with tap and drag scrub. */
export function PeriodActivityChart({
  activity,
  baseFilter,
  kind,
  onOpenFilter,
}: PeriodActivityChartProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined)
  const selectedKeyRef = useRef<string | undefined>(undefined)

  const selectBucket = useCallback((next?: string) => {
    if ((next ?? undefined) === (selectedKeyRef.current ?? undefined)) return
    hapticSelection()
    selectedKeyRef.current = next
    setSelectedKey(next)
  }, [])

  const { buckets } = activity
  if (buckets.length < 2) return null

  const maxValue = buckets.reduce((max, bucket) => Math.max(max, bucket.amount), 0)
  if (maxValue <= 0) return null

  const selectedBucket = selectedKey
    ? buckets.find((bucket) => bucket.key === selectedKey)
    : undefined
  const showInlineAmount = buckets.length <= 6
  const markerHeight = spacing.xs
  const columnHeight =
    PLOT_HEIGHT +
    (showInlineAmount ? typography.labelSm.lineHeight + spacing.xs : 0) +
    markerHeight +
    spacing.xs +
    typography.labelSm.lineHeight +
    spacing.xs

  const baseBarColor = kind === 'income' ? colors.primary : colors.onSurfaceVariant
  const selectedBarColor = kind === 'income' ? colors.primary : colors.onSurface

  return (
    <View layout={{ gap: spacing.xs, paddingTop: spacing.xs }}>
      <ChartColumns
        count={buckets.length}
        onSelect={(index) => {
          const bucket = buckets[index]
          if (bucket) selectBucket(bucket.key)
        }}
      >
        {buckets.map((bucket) => {
          const isSelected = selectedKey !== undefined && bucket.key === selectedKey
          const isDimmed = selectedKey !== undefined && !isSelected
          const hasBar = bucket.amount > 0
          const ratio = hasBar ? bucket.amount / maxValue : 0
          const barHeight = hasBar
            ? Math.max(BAR_MIN_HEIGHT, Math.round(ratio * PLOT_HEIGHT))
            : spacing.xs
          const barColor = hasBar
            ? isSelected
              ? selectedBarColor
              : baseBarColor
            : colors.onSurfaceVariant

          return (
            <ChartColumn
              key={bucket.key}
              id={`assistant-activity-${bucket.key}`}
              label={bucketAccessibleLabel(bucket, isSelected)}
              height={columnHeight}
              gap={spacing.xs}
              onPress={() => selectBucket(isSelected ? undefined : bucket.key)}
            >
              {showInlineAmount ? (
                <Text
                  font={fonts.tabularBold}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  color={
                    hasBar
                      ? isSelected
                        ? selectedBarColor
                        : kind === 'income'
                          ? colors.primary
                          : colors.onSurface
                      : colors.onSurfaceVariant
                  }
                  numberOfLines={1}
                >
                  {hasBar ? formatCOP(bucket.amount, { compact: true }) : ''}
                </Text>
              ) : null}
              <View
                layout={{
                  width: '100%',
                  maxWidth: 36,
                  height: barHeight,
                }}
                style={{
                  background: barColor,
                  cornerRadius: hasBar ? radii.sm : radii.full,
                  opacity: hasBar ? (isDimmed ? DIMMED_OPACITY : 1) : ZERO_BAR_OPACITY,
                }}
              />
              <View
                layout={{
                  height: markerHeight,
                  width: isSelected ? '72%' : markerHeight,
                  maxWidth: spacing.xl,
                }}
                style={{
                  background: isSelected ? colors.onSurface : undefined,
                  cornerRadius: radii.full,
                }}
              />
              <Text
                color={isSelected ? colors.onSurface : colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={isSelected ? 'semibold' : typography.labelSm.fontWeight}
                numberOfLines={1}
                textAlign="center"
                layout={{ width: '100%' }}
              >
                {bucket.label}
              </Text>
            </ChartColumn>
          )
        })}
      </ChartColumns>

      {selectedBucket ? (
        <View layout={{ gap: spacing.xs }}>
          <AnswerDivider />
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
              <Text {...typography.labelMd} color={colors.onSurface} numberOfLines={1}>
                {selectedBucket.fullLabel}
              </Text>
              <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
                {[movementCountLabel(selectedBucket.count), selectedBucket.topTitle]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Text
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              color={kind === 'income' ? colors.primary : colors.onSurface}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
            >
              {formatCOP(selectedBucket.amount)}
            </Text>
          </View>
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: spacing.sm,
            }}
          >
            {onOpenFilter ? (
              <Button
                variant="ghost"
                size="sm"
                title="Ver en Línea temporal"
                accessibilityLabel={`Ver movimientos de ${selectedBucket.fullLabel} en Línea temporal`}
                onPress={() =>
                  onOpenFilter({
                    ...baseFilter,
                    period: {
                      startISO: selectedBucket.startISO,
                      endISO: selectedBucket.endISO,
                    },
                  })
                }
              />
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              title="Ver todos"
              accessibilityLabel="Quitar selección del período"
              onPress={() => selectBucket(undefined)}
            />
          </View>
        </View>
      ) : (
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          Toca o desliza una barra para ver el detalle.
        </Text>
      )}
    </View>
  )
}
