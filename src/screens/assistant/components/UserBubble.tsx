import { Text, View } from 'nitro-ui-renderer'
import { useTheme } from '../../../theme/tokens'
import { CHAT_MAX_BUBBLE_WIDTH } from './chatLayout'

export interface UserBubbleProps {
  text: string
}

export function UserBubble({ text }: UserBubbleProps) {
  const { colors, radii, typography } = useTheme()

  return (
    <View
      layout={{
        alignSelf: 'flex-end',
        maxWidth: CHAT_MAX_BUBBLE_WIDTH,
        paddingHorizontal: 14,
        paddingVertical: 10,
      }}
      style={{
        background: colors.surfaceContainer,
        cornerRadius: radii['2xl'],
      }}
    >
      <Text
        color={colors.onSurface}
        fontSize={typography.bodyLg.fontSize}
        lineHeight={typography.bodyLg.lineHeight}
        fontWeight={typography.bodyLg.fontWeight}
      >
        {text}
      </Text>
    </View>
  )
}
