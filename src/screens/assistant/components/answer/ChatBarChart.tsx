import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { AnswerTrendMonth } from '../../../../domain/chat/query/types'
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
}

function MonthColumn({ month, mode, maxValue, plotHeight }: MonthColumnProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const columnRef = useRef<ViewRef | null>(null)

  useAccessibility(columnRef, trendMonthAccessibleLabel(month, mode), 'text', true, false, () => {})

  const showExpense = mode !== 'income'
  const showIncome = mode !== 'expense'
  const expenseRatio = trendBarRatio(month.expense, maxValue)
  const incomeRatio = trendBarRatio(month.income, maxValue)
  const expenseHeight =
    expenseRatio > 0 ? Math.max(BAR_MIN_HEIGHT, expenseRatio * plotHeight) : ZERO_BAR_HEIGHT
  const incomeHeight =
    incomeRatio > 0 ? Math.max(BAR_MIN_HEIGHT, incomeRatio * plotHeight) : ZERO_BAR_HEIGHT

  return (
    <View ref={columnRef} layout={{ flex: 1, alignItems: 'center', gap: spacing.xs }}>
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
        {showExpense ? (
          <ChartBar
            height={expenseHeight}
            color={expenseRatio > 0 ? colors.onSurfaceVariant : colors.outlineVariant}
            maxWidth={spacing.md}
            cornerRadius={radii.sm}
          />
        ) : null}
        {showIncome ? (
          <ChartBar
            height={incomeHeight}
            color={incomeRatio > 0 ? colors.primary : colors.outlineVariant}
            maxWidth={spacing.md}
            cornerRadius={radii.sm}
          />
        ) : null}
      </View>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
        textAlign="center"
        layout={{ width: '100%' }}
      >
        {trendMonthLabel(month)}
      </Text>
    </View>
  )
}

/** Native grouped bars for a monthly trend; no gestures and no TGfx surface. */
export function ChatBarChart({
  months,
  mode = 'both',
  height = CHAT_BAR_CHART_HEIGHT,
}: ChatBarChartProps) {
  const { spacing } = useTheme()

  if (months.length === 0) return null

  const plotHeight =
    Number.isFinite(height) && height > 0 ? Math.max(32, Math.round(height)) : CHAT_BAR_CHART_HEIGHT
  const maxValue = trendBarScale(months, mode)

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs }}>
      {months.map((month) => (
        <MonthColumn
          key={month.monthISO}
          month={month}
          mode={mode}
          maxValue={maxValue}
          plotHeight={plotHeight}
        />
      ))}
    </View>
  )
}
