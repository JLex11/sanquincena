import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer, QuerySpec } from '../../../../domain/chat/query/types'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { scopeLabel } from './answerLabels'
import { AnswerDivider, ScopeBadge } from './answerParts'
import type { AnswerHandlers } from './types'

type MetricAnswerData = Extract<ChatAnswer, { kind: 'metric' }>

export interface MetricAnswerProps extends AnswerHandlers {
  answer: MetricAnswerData
}

interface SuggestionChip {
  label: string
  patch: Partial<QuerySpec>
}

function getPendingChip(answer: MetricAnswerData): SuggestionChip | undefined {
  if (answer.scope === 'registered') {
    return { label: 'Ver solo pagados', patch: { scope: 'paid' } }
  }
  if (!answer.secondary) return undefined
  if (answer.scope === 'all') {
    return { label: 'Ver solo pagados', patch: { scope: 'paid' } }
  }
  return { label: 'Incluir pendientes', patch: { scope: 'all' } }
}

export function MetricAnswer({ answer, onSuggestion, onOpenFilter }: MetricAnswerProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const secondaryRef = useRef<ViewRef | null>(null)

  const amountLabel = formatCOP(answer.amount)
  const secondaryAmountLabel = answer.secondary ? formatCOP(answer.secondary.amount) : ''
  const scope = scopeLabel(answer.scope)
  const chip = getPendingChip(answer)
  const compareChip: SuggestionChip | undefined =
    answer.filter.period && answer.scope
      ? { label: 'Comparar con el mes anterior', patch: { compare: 'previous_period' } }
      : undefined

  useAccessibility(
    summaryRef,
    [answer.title, amountLabel, scope, answer.caption].filter(Boolean).join('. '),
    'text',
    true,
    false,
    () => {},
  )
  useAccessibility(
    secondaryRef,
    answer.secondary
      ? [answer.secondary.label, secondaryAmountLabel, answer.secondary.caption]
          .filter(Boolean)
          .join('. ')
      : undefined,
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

      <View ref={summaryRef} layout={{ gap: spacing.xs }}>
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
          color={answer.amount < 0 ? colors.error : colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          numberOfLines={1}
        >
          {amountLabel}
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

      {answer.secondary ? (
        <View layout={{ gap: 0 }}>
          <AnswerDivider />
          <View
            ref={secondaryRef}
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              paddingVertical: spacing.sm,
            }}
          >
            <View layout={{ flex: 1, flexShrink: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                numberOfLines={2}
              >
                {answer.secondary.label}
              </Text>
              {answer.secondary.caption ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                  numberOfLines={1}
                >
                  {answer.secondary.caption}
                </Text>
              ) : null}
            </View>
            <Text
              color={answer.secondary.amount < 0 ? colors.error : colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              numberOfLines={1}
              layout={{ flexShrink: 0 }}
            >
              {secondaryAmountLabel}
            </Text>
          </View>
        </View>
      ) : null}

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

      {compareChip || chip || onOpenFilter ? (
        <View layout={{ gap: spacing.sm }}>
          <AnswerDivider />
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {compareChip ? (
              <Button
                variant="subtle"
                size="sm"
                title={compareChip.label}
                accessibilityLabel={compareChip.label}
                disabled={!onSuggestion}
                onPress={() => onSuggestion?.(compareChip.patch)}
              />
            ) : null}
            {chip ? (
              <Button
                variant="subtle"
                size="sm"
                title={chip.label}
                accessibilityLabel={chip.label}
                disabled={!onSuggestion}
                onPress={() => onSuggestion?.(chip.patch)}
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
    </Card>
  )
}
