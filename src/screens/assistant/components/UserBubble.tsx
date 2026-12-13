import { Text, View } from 'nitro-ui-renderer'
import { useTheme } from '../../../theme/tokens'
import { CHAT_MAX_BUBBLE_WIDTH } from './chatLayout'

export interface UserBubbleProps {
  text: string
}

export function UserBubble({ text }: UserBubbleProps) {
  const { colors, radii, spacing, typography } = useTheme()

  return (
    <View
      layout={{
        alignSelf: 'flex-end',
        maxWidth: CHAT_MAX_BUBBLE_WIDTH,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
      }}
      style={{
        background: colors.primaryContainer,
        cornerRadius: radii['2xl'],
      }}
    >
      <Text
        color={colors.onPrimaryContainer}
        fontSize={typography.bodyLg.fontSize}
        lineHeight={typography.bodyLg.lineHeight}
        fontWeight={typography.bodyLg.fontWeight}
      >
        {text}
      </Text>
    </View>
  )
}
