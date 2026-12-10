import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { scopeLabel, trendTotals } from './answerLabels'
import { MetaChip, ScopeBadge } from './answerParts'
import { ChatBarChart } from './ChatBarChart'
import type { AnswerHandlers } from './types'

type TrendAnswerData = Extract<ChatAnswer, { kind: 'trend' }>

export interface TrendAnswerProps extends AnswerHandlers {
  answer: TrendAnswerData
}

/** Monthly expense/income trend with native bars and per-month labels. */
export function TrendAnswer({ answer, onOpenFilter }: TrendAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const totals = trendTotals(answer.months)
  const monthWord = answer.months.length === 1 ? 'mes' : 'meses'

  useAccessibility(
    summaryRef,
    [
      'Tendencia mensual',
      answer.title,
      scopeLabel(answer.scope),
      `Gasto ${formatCOP(totals.expense)}`,
      `Ingreso ${formatCOP(totals.income)}`,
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
    <Card variant="surface" layout={{ gap: spacing.md }}>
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
            {answer.title}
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

      <ChatBarChart months={answer.months} />

      {answer.months.length > 0 ? (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <MetaChip
            dotColor={colors.primary}
            tabular
            label={`Ingreso ${formatCOP(totals.income)}`}
          />
          <MetaChip
            dotColor={colors.onSurfaceVariant}
            tabular
            label={`Gasto ${formatCOP(totals.expense)}`}
          />
        </View>
      ) : null}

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

      {onOpenFilter ? (
        <Button
          variant="ghost"
          size="sm"
          title="Ver detalle"
          accessibilityLabel={`Ver detalle de ${answer.title}`}
          onPress={() => onOpenFilter(answer.filter)}
          layout={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </Card>
  )
}
