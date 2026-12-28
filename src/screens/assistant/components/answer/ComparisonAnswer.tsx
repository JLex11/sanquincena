import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Badge, Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../../components/ui/usePressFeedback'
import type { AnswerComparisonDriver, ChatAnswer } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { comparisonDeltaLabel, comparisonPercentLabel } from './answerLabels'
import { AnswerDivider, AnswerFooter, AnswerFrame, HorizontalBar, ScopeBadge } from './answerParts'
import type { AnswerFilterHandler, AnswerHandlers } from './types'

type ComparisonAnswerData = Extract<ChatAnswer, { kind: 'comparison' }>

export interface ComparisonAnswerProps extends AnswerHandlers {
  answer: ComparisonAnswerData
}

function DriverRow({
  driver,
  kind,
  onOpenFilter,
}: {
  driver: AnswerComparisonDriver
  kind: 'income' | 'expense' | undefined
  onOpenFilter?: AnswerFilterHandler
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const filter = driver.filter
  const interactive = Boolean(filter && onOpenFilter)
  const unfavorable =
    kind === 'expense' ? driver.delta > 0 : kind === 'income' ? driver.delta < 0 : false
  const deltaColor =
    driver.delta === 0 || !kind
      ? colors.onSurface
      : unfavorable
        ? colors.onWarningContainer
        : colors.primary
  const deltaLabel = formatCOP(driver.delta, { signed: true })
  const subtitle = `${formatCOP(driver.previousAmount, { compact: true })} → ${formatCOP(driver.currentAmount, { compact: true })}`
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => {
      if (filter) onOpenFilter?.(filter)
    },
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `${driver.label}. ${subtitle}. Diferencia ${deltaLabel}`,
    interactive ? 'button' : 'text',
    interactive,
    false,
    () => {
      if (filter) onOpenFilter?.(filter)
    },
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={interactive}
      layout={{
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.xs,
      }}
    >
      <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
        <Text {...typography.bodyMd} color={colors.onSurface} numberOfLines={1}>
          {driver.label}
        </Text>
        <Text {...typography.labelSm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <Text
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        color={deltaColor}
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {deltaLabel}
      </Text>
    </View>
  )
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

      {answer.drivers && answer.drivers.length > 0 ? (
        <View layout={{ gap: spacing.xs }}>
          <AnswerDivider />
          <Text {...typography.labelMd} color={colors.onSurfaceVariant} numberOfLines={1}>
            Qué movió la diferencia
          </Text>
          <View layout={{ gap: spacing.xxs }}>
            {answer.drivers.map((driver) => (
              <DriverRow
                key={driver.label}
                driver={driver}
                kind={answer.filter.kind}
                onOpenFilter={onOpenFilter}
              />
            ))}
          </View>
        </View>
      ) : null}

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
