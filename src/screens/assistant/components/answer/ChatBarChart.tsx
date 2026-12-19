import {
  createListDataSource,
  List,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { AnswerTrendMonth } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import {
  type TrendChartMode,
  trendBarRatio,
  trendBarScale,
  trendMonthAccessibleLabel,
  trendMonthLabel,
} from './answerLabels'

/** Default plot height; the month-label row sits below it. */
export const CHAT_BAR_CHART_HEIGHT = 132

const BAR_MIN_HEIGHT = 3
const ZERO_BAR_HEIGHT = 2
const BAR_GAP = 2

export interface ChatBarChartProps {
  months: ReadonlyArray<AnswerTrendMonth>
  mode?: TrendChartMode
  height?: number
  selectedMonthISO?: string
  onSelectMonth?: (monthISO: string | undefined) => void
}

interface ChartBarProps {
  height: number
  color: string
  maxWidth: number
  cornerRadius: number
}

function ChartBar({ height, color, maxWidth, cornerRadius }: ChartBarProps) {
  return <View layout={{ flex: 1, maxWidth, height }} style={{ background: color, cornerRadius }} />
}

interface MonthColumnProps {
  month: AnswerTrendMonth
  mode: TrendChartMode
  maxValue: number
  plotHeight: number
  selectedMonthISO?: string
  onSelectMonth?: (monthISO: string | undefined) => void
}

function MonthColumn({
  month,
  mode,
  maxValue,
  plotHeight,
  selectedMonthISO,
  onSelectMonth,
}: MonthColumnProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const columnRef = useRef<ViewRef | null>(null)
  const isSelected = selectedMonthISO !== undefined && month.monthISO === selectedMonthISO
  const isDimmed = selectedMonthISO !== undefined && !isSelected

  const handlePress = useCallback(() => {
    onSelectMonth?.(isSelected ? undefined : month.monthISO)
  }, [isSelected, month.monthISO, onSelectMonth])

  const { gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onSelectMonth),
    onPress: handlePress,
    pressedScale: 0.96,
    viewRef: columnRef,
  })

  useAccessibility(
    columnRef,
    trendMonthAccessibleLabel(month, mode),
    onSelectMonth ? 'button' : 'text',
    Boolean(onSelectMonth),
    false,
    handlePress,
  )

  const expenseRatio = trendBarRatio(month.expense, maxValue)
  const incomeRatio = trendBarRatio(month.income, maxValue)
  const expenseHeight =
    expenseRatio > 0 ? Math.max(BAR_MIN_HEIGHT, expenseRatio * plotHeight) : ZERO_BAR_HEIGHT
  const incomeHeight =
    incomeRatio > 0 ? Math.max(BAR_MIN_HEIGHT, incomeRatio * plotHeight) : ZERO_BAR_HEIGHT
  const amount = mode === 'both' ? undefined : Math.max(0, month[mode])
  const highlight =
    isSelected || (selectedMonthISO === undefined && (amount === maxValue || mode === 'both'))
  const color = highlight ? colors.primary : colors.surfaceContainerHigh

  return (
    <View
      ref={columnRef}
      isUserInteractionEnabled={Boolean(onSelectMonth)}
      gestureRecognizers={gestureRecognizers}
      layout={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', gap: spacing.xs }}
      style={{ opacity: isDimmed ? 0.42 : 1 }}
    >
      {amount !== undefined ? (
        <Text
          font={fonts.tabularBold}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          color={highlight ? colors.primary : colors.onSurface}
          numberOfLines={1}
        >
          {formatCOP(amount, { compact: true })}
        </Text>
      ) : null}
      {mode === 'both' ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            justifyContent: 'center',
            gap: BAR_GAP,
            width: '100%',
            height: plotHeight,
          }}
        >
          <ChartBar
            height={expenseHeight}
            color={expenseRatio > 0 ? colors.onSurfaceVariant : colors.outlineVariant}
            maxWidth={spacing.md}
            cornerRadius={radii.sm}
          />
          <ChartBar
            height={incomeHeight}
            color={incomeRatio > 0 ? color : colors.outlineVariant}
            maxWidth={spacing.md}
            cornerRadius={radii.sm}
          />
        </View>
      ) : (
        <View
          layout={{
            width: '100%',
            maxWidth: 44,
            height: mode === 'expense' ? expenseHeight : incomeHeight,
          }}
          style={{
            background:
              (mode === 'expense' ? expenseRatio : incomeRatio) > 0 ? color : colors.outlineVariant,
            cornerRadius: radii.sm,
          }}
        />
      )}
      <Text
        color={isSelected ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={isSelected ? 'semibold' : typography.labelSm.fontWeight}
        numberOfLines={1}
        textAlign="center"
        layout={{ width: '100%' }}
      >
        {trendMonthLabel(month)}
      </Text>
    </View>
  )
}

type ChartRows = { month: MonthColumnProps }
const renderers: ListRenderers<ChartRows> = {
  month: ({ item }) => (
    <View layout={{ width: item.data.mode === 'both' ? 54 : 76, height: '100%' }}>
      <MonthColumn {...item.data} />
    </View>
  ),
}

function LongChart({
  months,
  mode,
  maxValue,
  plotHeight,
  selectedMonthISO,
  onSelectMonth,
}: Omit<MonthColumnProps, 'month'> & Pick<ChatBarChartProps, 'months'>) {
  const { typography, spacing } = useTheme()
  const [dataSource] = useState(() => createListDataSource<ChartRows>())
  const height = plotHeight + 2 * (typography.labelSm.lineHeight + spacing.xs)
  useLayoutEffect(() => {
    dataSource.replaceData(
      months.map((month) => ({
        key: month.monthISO,
        type: 'month' as const,
        height,
        data: { month, mode, maxValue, plotHeight, selectedMonthISO, onSelectMonth },
      })),
      false,
    )
  }, [dataSource, months, mode, plotHeight, maxValue, height, selectedMonthISO, onSelectMonth])
  return (
    <List
      horizontal
      estimatedItemSize={mode === 'both' ? 54 : 76}
      layout={{ height, width: '100%', flexShrink: 0 }}
      dataSource={dataSource}
      renderers={renderers}
    />
  )
}

/** Keep the default six-month window together. Longer series scroll by month. */
export function ChatBarChart({
  months,
  mode = 'both',
  height = CHAT_BAR_CHART_HEIGHT,
  selectedMonthISO,
  onSelectMonth,
}: ChatBarChartProps) {
  const { spacing, fontScale } = useTheme()

  if (months.length === 0) return null

  const plotHeight =
    Number.isFinite(height) && height > 0 ? Math.max(32, Math.round(height)) : CHAT_BAR_CHART_HEIGHT
  const maxValue = trendBarScale(months, mode)
  if (months.length > (fontScale > 1.1 ? 4 : 6)) {
    return (
      <LongChart
        months={months}
        mode={mode}
        maxValue={maxValue}
        plotHeight={plotHeight}
        selectedMonthISO={selectedMonthISO}
        onSelectMonth={onSelectMonth}
      />
    )
  }

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs }}>
      {months.map((month) => (
        <MonthColumn
          key={month.monthISO}
          month={month}
          mode={mode}
          maxValue={maxValue}
          plotHeight={plotHeight}
          selectedMonthISO={selectedMonthISO}
          onSelectMonth={onSelectMonth}
        />
      ))}
    </View>
  )
}
