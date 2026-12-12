import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button, Card } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { useTheme } from '../../../../theme/tokens'
import type { AnswerHandlers } from './types'

type ClarifyAnswerData = Extract<ChatAnswer, { kind: 'clarify' }>

export interface ClarifyAnswerProps extends AnswerHandlers {
  answer: ClarifyAnswerData
}

export function ClarifyAnswer({ answer, onSuggestion, onOpenFilter }: ClarifyAnswerProps) {
  const { colors, spacing, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)

  useAccessibility(summaryRef, `${answer.title}. ${answer.body}`, 'text', true, false, () => {})

  return (
    <Card variant="surface" layout={{ gap: spacing.sm }}>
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
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
        >
          {answer.body}
        </Text>
      </View>

      {answer.suggestions.length > 0 ? (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {answer.suggestions.map((suggestion) => (
            <Button
              key={`${suggestion.label}-${JSON.stringify(suggestion.patch)}`}
              variant="subtle"
              size="sm"
              title={suggestion.label}
              accessibilityLabel={`Probar: ${suggestion.label}`}
              disabled={!onSuggestion}
              onPress={() => onSuggestion?.(suggestion.patch)}
            />
          ))}
        </View>
      ) : onOpenFilter ? (
        <Button variant="tonal" title="Ver movimientos" onPress={() => onOpenFilter({})} />
      ) : null}
    </Card>
  )
}
