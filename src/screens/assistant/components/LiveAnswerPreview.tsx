import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { memo, useRef } from 'react'
import { Button, Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../domain/chat/query/types'
import { formatCOP } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'
import { areLivePreviewPropsEqual, livePreviewModel } from '../livePreview'
import { ScopeBadge } from './answer/answerParts'

export interface LiveAnswerPreviewProps {
  answer: ChatAnswer
  onRespond?: () => void
}

/**
 * Compact preview of the answer the current text would produce. It lives in
 * the dock above the composer, so it is always a single row — overline and
 * title/meta on the left, amount on the right — and never stacks caption
 * lines under the keyboard. Sending with the composer arrow commits it and
 * turns it into a frozen answer card in the conversation, where the full
 * detail (caption, secondary, breakdowns) is shown.
 */
export const LiveAnswerPreview = memo(function LiveAnswerPreview({
  answer,
  onRespond,
}: LiveAnswerPreviewProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const model = livePreviewModel(answer)

  const amountLabel = model?.amount !== undefined ? formatCOP(model.amount) : undefined
  const summaryLabel = model
    ? [model.title, model.overline, amountLabel, model.caption, model.secondary]
        .filter((part): part is string => Boolean(part))
        .join('. ')
    : undefined
  // Caption/secondary stay in the accessibility summary above; visually they
  // collapse into one truncated meta line under the title.
  const metaLabel =
    answer.kind === 'metric' && answer.detail?.kind === 'available'
      ? (model?.caption ?? '')
      : model
        ? [model.caption, model.secondary]
            .filter((part): part is string => Boolean(part))
            .join(' · ')
        : ''

  useAccessibility(summaryRef, summaryLabel, 'text', true, false, () => {})

  if (!model) return null

  return (
    <Card variant="low" padding={spacing.sm}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View ref={summaryRef} layout={{ flex: 1, gap: spacing.xxs }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {model.overline}
            </Text>
            <ScopeBadge scope={model.scope} />
          </View>

          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {model.title}
            </Text>
            {amountLabel !== undefined ? (
              <Text
                color={
                  model.amount !== undefined && model.amount < 0 ? colors.error : colors.onSurface
                }
                font={fonts.tabularBold}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                numberOfLines={1}
              >
                {amountLabel}
              </Text>
            ) : null}
          </View>

          {metaLabel ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {metaLabel}
            </Text>
          ) : null}
        </View>
        {onRespond && (answer.kind === 'comparison' || answer.kind === 'trend') ? (
          <Button title="Responder" size="sm" onPress={onRespond} />
        ) : null}
      </View>
    </Card>
  )
}, areLivePreviewPropsEqual)
