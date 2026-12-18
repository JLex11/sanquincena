import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Badge, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { comparisonDeltaLabel, comparisonPercentLabel, shareBarWidth } from './answerLabels'
import { AnswerDivider, ScopeBadge } from './answerParts'
import type { AnswerHandlers } from './types'

type ComparisonAnswerData = Extract<ChatAnswer, { kind: 'comparison' }>

export interface ComparisonAnswerProps extends AnswerHandlers {
  answer: ComparisonAnswerData
}

/** Current vs. previous period comparison with a descriptive delta. */
export function ComparisonAnswer({ answer, onSuggestion, onOpenFilter }: ComparisonAnswerProps) {
  const { colors, fonts, spacing, typography, radii } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)

  const currentAmountLabel = formatCOP(answer.current.amount)
  const previousAmountLabel = formatCOP(answer.previous.amount)
  const max = Math.max(Math.abs(answer.current.amount), Math.abs(answer.previous.amount), 1)
  const direction = answer.direction
  const neutral = direction === 'equal' || !answer.filter.kind
  const warning =
    !neutral && (answer.filter.kind === 'expense' ? direction === 'up' : direction === 'down')
  const arrow = direction === 'up' ? '↑ ' : direction === 'down' ? '↓ ' : ''
  const deltaLabel = comparisonDeltaLabel(answer)
  const percentLabel = comparisonPercentLabel(answer)

  useAccessibility(
    summaryRef,
    [
      answer.title,
      `Actual: ${answer.current.label}, ${currentAmountLabel}`,
      `Anterior: ${answer.previous.label}, ${previousAmountLabel}`,
      deltaLabel,
      percentLabel,
      answer.caption,
    ].join('. '),
    'text',
    true,
    false,
    () => {},
  )

  return (
    <View layout={{ gap: spacing.md }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text
          color={colors.onSurface}
          {...typography.titleLg}
          numberOfLines={2}
          layout={{ flexShrink: 1 }}
        >
          {`${answer.overline} · ${answer.title}`}
        </Text>
        <ScopeBadge scope={answer.scope} />
      </View>

      <View ref={summaryRef} layout={{ gap: spacing.sm }}>
        <View
          layout={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm }}
        >
          <Text
            color={
              neutral ? colors.onSurface : warning ? colors.onWarningContainer : colors.primary
            }
            font={fonts.tabularBold}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
          >
            {arrow + deltaLabel}
          </Text>
          {direction !== 'equal' ? (
            <Badge
              label={percentLabel}
              tone={warning ? 'warning' : neutral ? 'neutral' : 'primary'}
            />
          ) : null}
        </View>
        {[answer.current, answer.previous].map((side, index) => (
          <View key={index === 0 ? 'current' : 'previous'} layout={{ gap: spacing.xs }}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Text
                {...typography.bodyMd}
                color={colors.onSurface}
                numberOfLines={1}
                layout={{ flex: 1, flexShrink: 1 }}
              >
                {side.label}
              </Text>
              <Text
                font={fonts.tabularBold}
                fontSize={typography.titleMd.fontSize}
                color={colors.onSurface}
                numberOfLines={1}
                layout={{ flexShrink: 0 }}
              >
                {formatCOP(side.amount)}
              </Text>
            </View>
            <View
              layout={{ height: spacing.sm }}
              style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
            >
              <View
                layout={{ height: spacing.sm, width: shareBarWidth(Math.abs(side.amount) / max) }}
                style={{
                  background:
                    index === 1 || neutral
                      ? colors.outline
                      : warning
                        ? colors.warning
                        : colors.primary,
                  cornerRadius: radii.full,
                }}
              />
            </View>
            <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
              {side.caption}
            </Text>
          </View>
        ))}
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {answer.caption}
        </Text>
      </View>

      {answer.footnote ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {answer.footnote}
        </Text>
      ) : null}

      {onSuggestion || onOpenFilter ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {onSuggestion ? (
              <Button
                variant="subtle"
                size="sm"
                title="Por categoría"
                accessibilityLabel="Ver desglose por categoría"
                onPress={() =>
                  onSuggestion({
                    kind: 'breakdown',
                    grouping: 'category',
                    compare: undefined,
                    comparePeriod: undefined,
                  })
                }
              />
            ) : null}
            {onSuggestion ? (
              <Button
                variant="subtle"
                size="sm"
                title="Ver período actual"
                accessibilityLabel="Ver el período actual"
                onPress={() => onSuggestion({ compare: undefined, comparePeriod: undefined })}
              />
            ) : null}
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
