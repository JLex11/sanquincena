import { createListDataSource, List, type ListRenderers, Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useState } from 'react'
import { ChartColumn, ChartColumns } from '../../../../components/ChartColumns'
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
import { chatBarColumnHeight } from './chatBarChartModel'

/** Default plot height; the month-label row sits below it. */
export const CHAT_BAR_CHART_HEIGHT = 132

const BAR_MIN_HEIGHT = 3
const ZERO_BAR_HEIGHT = 2
const BAR_GAP = 2
/** Non-selected columns recede like the rest of the app's charts. */
const DIMMED_OPACITY = 0.38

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
  const isSelected = selectedMonthISO !== undefined && month.monthISO === selectedMonthISO
  const isDimmed = selectedMonthISO !== undefined && !isSelected

  const handlePress = () => {
    onSelectMonth?.(isSelected ? undefined : month.monthISO)
  }

  // Same color language as Historial y Cierre: income green, expense neutral.
  const incomeColor = colors.primary
  const expenseColor = colors.onSurfaceVariant
  const amount = mode === 'both' ? undefined : Math.max(0, month[mode])
  const amountColor = mode === 'expense' ? colors.onSurface : incomeColor

  const expenseRatio = trendBarRatio(month.expense, maxValue)
  const incomeRatio = trendBarRatio(month.income, maxValue)
  const expenseHeight =
    expenseRatio > 0 ? Math.max(BAR_MIN_HEIGHT, expenseRatio * plotHeight) : ZERO_BAR_HEIGHT
  const incomeHeight =
    incomeRatio > 0 ? Math.max(BAR_MIN_HEIGHT, incomeRatio * plotHeight) : ZERO_BAR_HEIGHT

  const baseLabel = trendMonthAccessibleLabel(month, mode)
  const label = isSelected ? `${baseLabel}. Seleccionado. Toca para ver todos los meses` : baseLabel
  const columnHeight = chatBarColumnHeight({
    mode,
    plotHeight,
    labelLineHeight: typography.labelSm.lineHeight,
    markerHeight: spacing.xs,
    gap: spacing.xs,
  })

  return (
    <ChartColumn
      label={label}
      id={`assistant-month-${month.monthISO}`}
      onPress={handlePress}
      height={columnHeight}
      gap={spacing.xs}
    >
      {amount !== undefined ? (
        <Text
          font={fonts.tabularBold}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          color={amountColor}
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
          style={{ opacity: isDimmed ? DIMMED_OPACITY : 1 }}
        >
          <ChartBar
            height={expenseHeight}
            color={expenseRatio > 0 ? expenseColor : colors.outlineVariant}
            maxWidth={spacing.md}
            cornerRadius={radii.sm}
          />
          <ChartBar
            height={incomeHeight}
            color={incomeRatio > 0 ? incomeColor : colors.outlineVariant}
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
              (mode === 'expense' ? expenseRatio : incomeRatio) > 0
                ? mode === 'expense'
                  ? expenseColor
                  : incomeColor
                : colors.outlineVariant,
            cornerRadius: radii.sm,
            opacity: isDimmed ? DIMMED_OPACITY : 1,
          }}
        />
      )}
      <View
        layout={{
          height: spacing.xs,
          width: isSelected ? '72%' : spacing.xs,
          maxWidth: spacing.xl,
        }}
        style={{ background: isSelected ? colors.onSurface : undefined, cornerRadius: radii.full }}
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
        {trendMonthLabel(month)}
      </Text>
    </ChartColumn>
  )
}

type ChartRows = { month: MonthColumnProps & { columnHeight: number } }
const renderers: ListRenderers<ChartRows> = {
  month: ({ item }) => (
    <View layout={{ width: item.data.mode === 'both' ? 54 : 76, height: item.data.columnHeight }}>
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
  const height = chatBarColumnHeight({
    mode,
    plotHeight,
    labelLineHeight: typography.labelSm.lineHeight,
    markerHeight: spacing.xs,
    gap: spacing.xs,
  })
  useLayoutEffect(() => {
    dataSource.replaceData(
      months.map((month) => ({
        key: month.monthISO,
        type: 'month' as const,
        height,
        data: {
          month,
          mode,
          maxValue,
          plotHeight,
          selectedMonthISO,
          onSelectMonth,
          columnHeight: height,
        },
      })),
      false,
    )
  }, [dataSource, months, mode, plotHeight, maxValue, height, selectedMonthISO, onSelectMonth])
  return (
    <List
      horizontal
      estimatedItemSize={mode === 'both' ? 54 : 76}
      // flex: 0 keeps the fixed height: the renderer defaults new Lists to flex: 1,
      // whose basis-0 collapses the carousel inside a wrap-content answer card.
      layout={{ flex: 0, height, width: '100%', flexShrink: 0 }}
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
  const { fontScale } = useTheme()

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
    <ChartColumns
      count={months.length}
      onSelect={(index) => onSelectMonth?.(months[index]?.monthISO)}
    >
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
    </ChartColumns>
  )
}
