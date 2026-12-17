import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { trendQuickChips } from './answerChips'
import { scopeLabel, trendMonthLabel, trendTotals } from './answerLabels'
import { AnswerDivider, MetaChip, ScopeBadge } from './answerParts'
import { ChatBarChart } from './ChatBarChart'
import type { AnswerHandlers } from './types'

type TrendAnswerData = Extract<ChatAnswer, { kind: 'trend' }>

export interface TrendAnswerProps extends AnswerHandlers {
  answer: TrendAnswerData
  todayISO?: string
}

/** Monthly expense/income trend with native bars and per-month labels. */
export function TrendAnswer({ answer, todayISO, onSuggestion, onOpenFilter }: TrendAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const totals = trendTotals(answer.months)
  const quickChips = trendQuickChips(answer, todayISO)
  const monthWord = answer.months.length === 1 ? 'mes' : 'meses'
  const mode = answer.filter.kind ?? 'both'
  const series = mode === 'both' ? (['expense', 'income'] as const) : [mode]
  const title =
    mode === 'both'
      ? answer.title
      : mode === 'expense'
        ? 'Tendencia de gastos'
        : 'Tendencia de ingresos'
  const first = answer.months[0]
  const last = answer.months[answer.months.length - 1]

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
    <View layout={{ gap: spacing.md }}>
      <View
        ref={summaryRef}
        layout={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}
      >
        <View layout={{ flex: 1, gap: spacing.xs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={2}
          >
            {title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {answer.caption}
          </Text>
        </View>
        <ScopeBadge scope={answer.scope} />
      </View>

      <ChatBarChart months={answer.months} mode={mode} />

      {first && last
        ? series.map((kind) => {
            const delta = Math.max(0, last[kind]) - Math.max(0, first[kind])
            const unfavorable = kind === 'expense' ? delta > 0 : delta < 0
            return (
              <View key={kind} layout={{ gap: spacing.sm }}>
                <AnswerDivider />
                <MetaChip
                  dotColor={
                    mode === 'both' && kind === 'expense' ? colors.onSurfaceVariant : colors.primary
                  }
                  tabular
                  label={`${kind === 'expense' ? 'Gasto' : 'Ingreso'} ${formatCOP(totals[kind])}`}
                />
                <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <Text {...typography.bodySm} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
                    Promedio mensual
                  </Text>
                  <Text
                    font={fonts.tabularBold}
                    fontSize={typography.titleMd.fontSize}
                    color={colors.onSurface}
                  >
                    {formatCOP(totals[kind] / answer.months.length)}
                  </Text>
                </View>
                {answer.months.length > 1 ? (
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text
                      {...typography.bodySm}
                      color={colors.onSurfaceVariant}
                      layout={{ flex: 1 }}
                    >{`${trendMonthLabel(first)} a ${trendMonthLabel(last)}`}</Text>
                    <Text
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      color={
                        delta === 0
                          ? colors.onSurface
                          : unfavorable
                            ? colors.onWarningContainer
                            : colors.primary
                      }
                    >
                      {formatCOP(delta, { signed: true })}
                    </Text>
                  </View>
                ) : null}
              </View>
            )
          })
        : null}

      {answer.footnote ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={3}
        >
          {answer.footnote}
        </Text>
      ) : null}

      {onOpenFilter || (onSuggestion && quickChips.length > 0) ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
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
          </View>
        </View>
      ) : null}
    </View>
  )
}
