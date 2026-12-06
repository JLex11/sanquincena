import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import type { ChatCandidate } from '../../../domain/chat/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../../theme/tokens'

export interface AlternativeChipProps {
  candidate: ChatCandidate
  onPress: () => void
  exiting?: boolean
}

export function AlternativeChip({ candidate, onPress, exiting = false }: AlternativeChipProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress,
    pressedScale: 0.95,
  })
  useAccessibility(viewRef, `Registrar ${candidate.label}`, 'button', true, false, onPress)

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        alignSelf: 'flex-start',
        height: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: colors.surfaceContainerLow,
        cornerRadius: radii.full,
        opacity: exiting ? 0.35 : 1,
        scale: exiting ? 0.96 : 1,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      <Image
        image={icons.plus}
        resizeMode="contain"
        layout={{ width: 14, height: 14 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
      <Text
        color={colors.onSurface}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
      >
        {candidate.label}
      </Text>
    </View>
  )
}
