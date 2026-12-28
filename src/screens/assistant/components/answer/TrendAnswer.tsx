import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { Button, SegmentedControl } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { daysInMonth, formatCOP } from '../../../../domain/format'
import { hapticSelection } from '../../../../native/haptics'
import { useTheme } from '../../../../theme/tokens'
import { trendQuickChips } from './answerChips'
import { scopeLabel, type TrendChartMode, trendMonthLabel, trendTotals } from './answerLabels'
import {
  AnswerDivider,
  AnswerFooter,
  AnswerFrame,
  MetricGridCell,
  ScopeBadge,
  ShareDot,
} from './answerParts'
import { ChatBarChart } from './ChatBarChart'
import type { AnswerHandlers } from './types'

type TrendAnswerData = Extract<ChatAnswer, { kind: 'trend' }>

const SERIES_OPTIONS = [
  { value: 'both', label: 'Ambos' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
] as const

function monthPeriodRange(monthISO: string): { startISO: string; endISO: string } {
  const year = Number(monthISO.slice(0, 4))
  const month = Number(monthISO.slice(5, 7))
  const lastDay = String(daysInMonth(year, month)).padStart(2, '0')
  return { startISO: `${monthISO}-01`, endISO: `${monthISO}-${lastDay}` }
}

export interface TrendAnswerProps extends AnswerHandlers {
  answer: TrendAnswerData
  todayISO?: string
}

/** Monthly expense/income trend with interactive bars, series toggle and KPI summaries. */
export function TrendAnswer({ answer, todayISO, onSuggestion, onOpenFilter }: TrendAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const [seriesMode, setSeriesMode] = useState<TrendChartMode>('both')
  const [selectedMonthISO, setSelectedMonthISO] = useState<string | undefined>(undefined)
  // Taps and drag-scrub funnel here: tick only when the selected month changes.
  const selectedMonthRef = useRef<string | undefined>(undefined)
  const selectMonth = useCallback((next?: string) => {
    if ((next ?? undefined) === (selectedMonthRef.current ?? undefined)) return
    hapticSelection()
    selectedMonthRef.current = next
    setSelectedMonthISO(next)
  }, [])

  const totals = trendTotals(answer.months)
  const quickChips = trendQuickChips(answer, todayISO)
  const monthWord = answer.months.length === 1 ? 'mes' : 'meses'
  const fixedMode = answer.filter.kind
  const mode: TrendChartMode = fixedMode ?? seriesMode
  const series = mode === 'both' ? (['expense', 'income'] as const) : [mode]
  const titleSuffix = answer.title.startsWith('Tendencia · ')
    ? answer.title.slice('Tendencia'.length)
    : ''
  const title =
    fixedMode === 'expense'
      ? `Tendencia de gastos${titleSuffix}`
      : fixedMode === 'income'
        ? `Tendencia de ingresos${titleSuffix}`
        : answer.title
  const first = answer.months[0]
  const last = answer.months[answer.months.length - 1]
  const selectedMonth = selectedMonthISO
    ? answer.months.find((month) => month.monthISO === selectedMonthISO)
    : undefined
  const showSeriesToggle = !fixedMode && answer.months.length > 0

  useAccessibility(
    summaryRef,
    [
      'Tendencia mensual',
      title,
      scopeLabel(answer.scope),
      mode !== 'income' && `Gasto ${formatCOP(totals.expense)}`,
      mode !== 'expense' && `Ingreso ${formatCOP(totals.income)}`,
      `en ${answer.months.length} ${monthWord}`,
    ]
      .filter(Boolean)
      .join('. '),
    'text',
    true,
    false,
    () => {},
  )

  return (
    <AnswerFrame
      title={title}
      trailing={<ScopeBadge scope={answer.scope} />}
      headerRef={summaryRef}
    >
      {answer.caption ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {answer.caption}
        </Text>
      ) : null}

      {showSeriesToggle ? (
        <SegmentedControl
          options={SERIES_OPTIONS}
          value={seriesMode}
          onChange={setSeriesMode}
          fullWidth
        />
      ) : null}

      {mode !== 'both' && answer.months.length > 1 && totals[mode] > 0 ? (
        <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {`Promedio mensual: ${formatCOP(Math.round(totals[mode] / answer.months.length))}`}
        </Text>
      ) : null}

      <ChatBarChart
        months={answer.months}
        mode={mode}
        selectedMonthISO={selectedMonthISO}
        onSelectMonth={answer.months.length > 1 ? selectMonth : undefined}
      />

      {answer.months.length > 1 && !selectedMonth ? (
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          Toca o desliza un mes para ver su detalle.
        </Text>
      ) : null}

      {selectedMonth ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <Text
              {...typography.titleMd}
              color={colors.onSurface}
              numberOfLines={1}
              layout={{ flex: 1, flexShrink: 1 }}
            >
              {trendMonthLabel(selectedMonth)}
            </Text>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              {onOpenFilter ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Ver movimientos"
                  accessibilityLabel={`Ver movimientos de ${trendMonthLabel(selectedMonth)}`}
                  onPress={() =>
                    onOpenFilter({
                      ...answer.filter,
                      period: monthPeriodRange(selectedMonth.monthISO),
                    })
                  }
                  layout={{ flexShrink: 0 }}
                />
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                title="Ver todos"
                accessibilityLabel="Volver al resumen de todos los meses"
                onPress={() => selectMonth(undefined)}
                layout={{ flexShrink: 0 }}
              />
            </View>
          </View>
          {mode === 'both' ? (
            <View layout={{ gap: spacing.md }}>
              <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
                <MetricGridCell
                  label="Gasto"
                  value={formatCOP(Math.max(0, selectedMonth.expense))}
                />
                <MetricGridCell
                  label="Ingreso"
                  value={formatCOP(Math.max(0, selectedMonth.income))}
                />
              </View>
              <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
                <MetricGridCell
                  label="Diferencia"
                  value={formatCOP(
                    Math.max(0, selectedMonth.income) - Math.max(0, selectedMonth.expense),
                    { signed: true },
                  )}
                  tone={
                    selectedMonth.income - selectedMonth.expense > 0
                      ? 'positive'
                      : selectedMonth.income - selectedMonth.expense < 0
                        ? 'negative'
                        : 'default'
                  }
                />
              </View>
            </View>
          ) : (
            <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
              <MetricGridCell
                label={mode === 'expense' ? 'Gasto del mes' : 'Ingreso del mes'}
                value={formatCOP(Math.max(0, selectedMonth[mode]))}
              />
              <MetricGridCell
                label="Vs. promedio"
                value={formatCOP(
                  Math.max(0, selectedMonth[mode]) - totals[mode] / answer.months.length,
                  { signed: true },
                )}
                tone={
                  Math.max(0, selectedMonth[mode]) === totals[mode] / answer.months.length
                    ? 'default'
                    : (
                          mode === 'expense'
                            ? selectedMonth[mode] > totals[mode] / answer.months.length
                            : selectedMonth[mode] < totals[mode] / answer.months.length
                        )
                      ? 'negative'
                      : 'positive'
                }
              />
            </View>
          )}
        </View>
      ) : first && last ? (
        series.map((kind) => {
          const delta = Math.max(0, last[kind]) - Math.max(0, first[kind])
          const unfavorable = kind === 'expense' ? delta > 0 : delta < 0
          const dotColor = kind === 'expense' ? colors.onSurfaceVariant : colors.primary
          return (
            <View key={kind} layout={{ gap: spacing.sm }}>
              <AnswerDivider />
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <ShareDot color={dotColor} />
                <Text
                  {...typography.titleMd}
                  color={colors.onSurface}
                  layout={{ flex: 1, flexShrink: 1 }}
                  numberOfLines={1}
                >
                  {kind === 'expense' ? 'Gasto total' : 'Ingreso total'}
                </Text>
                <Text
                  font={fonts.tabularBold}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  color={colors.onSurface}
                  numberOfLines={1}
                  layout={{ flexShrink: 0 }}
                >
                  {formatCOP(totals[kind])}
                </Text>
              </View>
              <View layout={{ flexDirection: 'row', gap: spacing.lg }}>
                <MetricGridCell
                  label="Promedio mensual"
                  value={formatCOP(totals[kind] / answer.months.length)}
                />
                {answer.months.length > 1 ? (
                  <MetricGridCell
                    label={`${trendMonthLabel(first)} a ${trendMonthLabel(last)}`}
                    value={formatCOP(delta, { signed: true })}
                    tone={delta === 0 ? 'default' : unfavorable ? 'negative' : 'positive'}
                  />
                ) : null}
              </View>
            </View>
          )
        })
      ) : null}

      {answer.footnote ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={3}>
          {answer.footnote}
        </Text>
      ) : null}

      {onOpenFilter || (onSuggestion && quickChips.length > 0) ? (
        <AnswerFooter>
          {onSuggestion
            ? quickChips.map((item) => (
                <Button
                  key={item.label}
                  variant="subtle"
                  size="sm"
                  title={item.label}
                  accessibilityLabel={item.label}
                  onPress={() => onSuggestion(item.patch)}
                />
              ))
            : null}
          {onOpenFilter ? (
            <Button
              variant="ghost"
              size="sm"
              title="Ver detalle"
              accessibilityLabel={`Ver detalle de ${answer.title}`}
              onPress={() => onOpenFilter(answer.filter)}
            />
          ) : null}
        </AnswerFooter>
      ) : null}
    </AnswerFrame>
  )
}
