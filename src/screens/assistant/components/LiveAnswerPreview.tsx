import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button, Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../domain/chat/query/types'
import { formatCOP } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'
import { livePreviewModel } from '../livePreview'
import { ScopeBadge } from './answer/answerParts'

export interface LiveAnswerPreviewProps {
  answer: ChatAnswer
  onRespond: () => void
  /** Keyboard-open mode: keep the action visible in the reduced viewport. */
  compact?: boolean
}

/**
 * Compact preview of the answer the current text would produce. «Responder»
 * commits it and turns it into a frozen answer card in the conversation.
 */
export function LiveAnswerPreview({ answer, onRespond, compact = false }: LiveAnswerPreviewProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)
  const model = livePreviewModel(answer)

  const amountLabel = model?.amount !== undefined ? formatCOP(model.amount) : undefined
  const summaryLabel = model
    ? [model.title, model.overline, amountLabel, model.caption, model.secondary]
        .filter((part): part is string => Boolean(part))
        .join('. ')
    : undefined

  useAccessibility(summaryRef, summaryLabel, 'text', true, false, () => {})

  if (!model) return null

  return (
    <Card
      variant="low"
      padding={compact ? spacing.sm : spacing.md}
      layout={{ gap: compact ? spacing.xs : spacing.sm }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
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

      <View ref={summaryRef} layout={{ gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
        >
          {model.title}
        </Text>
        {amountLabel !== undefined ? (
          <Text
            color={model.amount !== undefined && model.amount < 0 ? colors.error : colors.onSurface}
            font={fonts.tabularBold}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            numberOfLines={1}
          >
            {amountLabel}
          </Text>
        ) : null}
        {!compact && model.caption ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {model.caption}
          </Text>
        ) : null}
        {!compact && model.secondary ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {model.secondary}
          </Text>
        ) : null}
      </View>

      <Button
        variant="primary"
        size="sm"
        title="Responder"
        accessibilityLabel="Responder consulta"
        onPress={onRespond}
        layout={{ alignSelf: 'flex-end' }}
      />
    </Card>
  )
}
