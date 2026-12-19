import { Text, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Button } from '../../../../components/ui'
import { useAccessibility } from '../../../../components/ui/useAccessibility'
import type { ChatAnswer } from '../../../../domain/chat/query/types'
import { useTheme } from '../../../../theme/tokens'
import { AnswerFooter, AnswerFrame } from './answerParts'
import type { AnswerHandlers } from './types'

type ClarifyAnswerData = Extract<ChatAnswer, { kind: 'clarify' }>

export interface ClarifyAnswerProps extends AnswerHandlers {
  answer: ClarifyAnswerData
}

export function ClarifyAnswer({ answer, onSuggestion, onOpenFilter }: ClarifyAnswerProps) {
  const { colors, typography } = useTheme()
  const summaryRef = useRef<ViewRef | null>(null)

  useAccessibility(summaryRef, `${answer.title}. ${answer.body}`, 'text', true, false, () => {})

  return (
    <AnswerFrame title={answer.title} headerRef={summaryRef}>
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
        {answer.body}
      </Text>

      {onSuggestion && answer.suggestions.length > 0 ? (
        <AnswerFooter>
          {answer.suggestions.map((suggestion) => (
            <Button
              key={`${suggestion.label}-${JSON.stringify(suggestion.patch)}`}
              variant="subtle"
              size="sm"
              title={suggestion.label}
              accessibilityLabel={`Probar: ${suggestion.label}`}
              onPress={() => onSuggestion(suggestion.patch)}
            />
          ))}
        </AnswerFooter>
      ) : onOpenFilter && answer.suggestions.length === 0 ? (
        <Button
          fullWidth
          variant="tonal"
          size="sm"
          title="Ver movimientos"
          onPress={() => onOpenFilter({})}
        />
      ) : null}
    </AnswerFrame>
  )
}
