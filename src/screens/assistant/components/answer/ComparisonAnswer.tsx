import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Badge, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { comparisonDeltaLabel, comparisonPercentLabel } from './answerLabels'
import { AnswerDivider, AnswerFooter, AnswerFrame, HorizontalBar, ScopeBadge } from './answerParts'
import type { AnswerHandlers } from './types'

type ComparisonAnswerData = Extract<ChatAnswer, { kind: 'comparison' }>

export interface ComparisonAnswerProps extends AnswerHandlers {
  answer: ComparisonAnswerData
}

/** Current vs. previous period comparison with rounded horizontal bars. */
export function ComparisonAnswer({ answer, onSuggestion, onOpenFilter }: ComparisonAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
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
    <AnswerFrame title={answer.title} trailing={<ScopeBadge scope={answer.scope} />}>
      <View ref={summaryRef} layout={{ gap: spacing.md }}>
        <View layout={{ gap: spacing.xxs }}>
          <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
            {answer.overline}
          </Text>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: spacing.sm,
            }}
          >
            <Text
              color={
                neutral ? colors.onSurface : warning ? colors.onWarningContainer : colors.primary
              }
              font={fonts.tabularBold}
              fontSize={typography.headlineLg.fontSize}
              lineHeight={typography.headlineLg.lineHeight}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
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
        </View>

        <AnswerDivider />

        <View layout={{ gap: spacing.md }}>
          {[answer.current, answer.previous].map((side, index) => (
            <View key={index === 0 ? 'current' : 'previous'} layout={{ gap: spacing.xs }}>
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Text
                  {...typography.bodyMd}
                  color={index === 0 ? colors.onSurface : colors.onSurfaceVariant}
                  numberOfLines={1}
                  layout={{ flex: 1, flexShrink: 1 }}
                >
                  {side.label}
                </Text>
                <Text
                  font={fonts.tabularBold}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  color={colors.onSurface}
                  numberOfLines={1}
                  layout={{ flexShrink: 0 }}
                >
                  {formatCOP(side.amount)}
                </Text>
              </View>
              <HorizontalBar
                ratio={Math.abs(side.amount) / max}
                height={12}
                color={
                  index === 1 || neutral
                    ? colors.outline
                    : warning
                      ? colors.warning
                      : colors.primary
                }
              />
              {side.caption ? (
                <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
                  {side.caption}
                </Text>
              ) : null}
            </View>
          ))}
        </View>

        {answer.caption ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {answer.caption}
          </Text>
        ) : null}
      </View>

      {answer.footnote ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={2}>
          {answer.footnote}
        </Text>
      ) : null}

      {onSuggestion || onOpenFilter ? (
        <AnswerFooter>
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
        </AnswerFooter>
      ) : null}
    </AnswerFrame>
  )
}
