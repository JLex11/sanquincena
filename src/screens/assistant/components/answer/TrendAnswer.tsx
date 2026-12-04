import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { scopeLabel, trendTotals } from './answerLabels'
import { ScopeBadge } from './answerParts'
import { ChatBarChart } from './ChatBarChart'

type TrendAnswerData = Extract<ChatAnswer, { kind: 'trend' }>

export interface TrendAnswerProps {
  answer: TrendAnswerData
}

function LegendItem({ color, label }: { color: string; label: string }) {
  const { colors, radii, spacing, typography } = useTheme()

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
      <View
        layout={{ width: spacing.sm, height: spacing.sm }}
        style={{ background: color, cornerRadius: radii.sm }}
      />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  )
}

/** Monthly expense/income trend with native bars and per-month labels. */
export function TrendAnswer({ answer }: TrendAnswerProps) {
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
            numberOfLines={2}
          >
            {answer.caption}
          </Text>
        </View>
        <ScopeBadge scope={answer.scope} />
      </View>

      <ChatBarChart months={answer.months} />

      {answer.months.length > 0 ? (
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
          <LegendItem color={colors.onSurfaceVariant} label="Gasto" />
          <LegendItem color={colors.primary} label="Ingreso" />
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
    </Card>
  )
}
