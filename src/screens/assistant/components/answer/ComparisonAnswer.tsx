import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { comparisonDeltaLabel, comparisonPercentLabel, comparisonSummary } from './answerLabels'
import { ScopeBadge } from './answerParts'
import type { AnswerHandlers } from './types'

type ComparisonAnswerData = Extract<ChatAnswer, { kind: 'comparison' }>

export interface ComparisonAnswerProps extends AnswerHandlers {
  answer: ComparisonAnswerData
}

function safeAmount(value: number): number {
  return Number.isFinite(value) ? Math.abs(value) : 0
}

/** Current vs. previous period comparison with a descriptive delta. */
export function ComparisonAnswer({ answer, onSuggestion, onOpenFilter }: ComparisonAnswerProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)

  const currentAmountLabel = formatCOP(safeAmount(answer.current.amount))
  const previousAmountLabel = formatCOP(safeAmount(answer.previous.amount))
  const deltaLabel = comparisonDeltaLabel(answer)
  const percentLabel = comparisonPercentLabel(answer)
  const summary = comparisonSummary(answer)

  useAccessibility(
    summaryRef,
    [
      answer.title,
      `Actual: ${answer.current.label}, ${currentAmountLabel}`,
      `Anterior: ${answer.previous.label}, ${previousAmountLabel}`,
      deltaLabel,
      percentLabel,
    ].join('. '),
    'text',
    true,
    false,
    () => {},
  )

  return (
    <Card variant="surface" layout={{ gap: spacing.md }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {answer.overline}
        </Text>
        <ScopeBadge scope={answer.scope} />
      </View>

      <View ref={summaryRef} layout={{ gap: spacing.sm }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
          numberOfLines={2}
        >
          {answer.title}
        </Text>

        <View layout={{ gap: spacing.xs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {answer.current.label}
          </Text>
          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.headlineLg.fontSize}
            lineHeight={typography.headlineLg.lineHeight}
            numberOfLines={1}
          >
            {currentAmountLabel}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {answer.current.caption}
          </Text>
        </View>

        <View
          layout={{ gap: spacing.xs, padding: spacing.md }}
          style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {answer.previous.label}
          </Text>
          <Text
            color={colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            numberOfLines={1}
          >
            {previousAmountLabel}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {answer.previous.caption}
          </Text>
        </View>

        <Text
          color={colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
          numberOfLines={3}
        >
          {summary}
        </Text>
      </View>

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

      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Button
          variant="subtle"
          size="sm"
          title="Ver período actual"
          accessibilityLabel="Ver el período actual"
          disabled={!onSuggestion}
          onPress={() => onSuggestion?.({ compare: undefined })}
        />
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
    </Card>
  )
}
