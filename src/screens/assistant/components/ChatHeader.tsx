import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import {
  FLOATING_HEADER_BAR_HEIGHT,
  FLOATING_HEADER_TOP_GAP,
  FloatingHeaderFade,
  FloatingIconButton,
  FloatingPill,
} from '../../../components/ui'
import { useTheme } from '../../../theme/tokens'

export interface ChatHeaderProps {
  onClose: () => void
  onNew: () => void
  canReset: boolean
}

/**
 * Edge-to-edge chat header: the conversation scrolls behind the status bar and
 * the controls float over it in the same pills used by the tab screens.
 */
export function ChatHeader({ onClose, onNew, canReset }: ChatHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const topY = insets.top + FLOATING_HEADER_TOP_GAP
  const fadeHeight = topY + FLOATING_HEADER_BAR_HEIGHT + 24
  // Keep the centered title clear of the two floating action pills.
  const centerInset = FLOATING_HEADER_BAR_HEIGHT + spacing.pageMargin + spacing.xs

  return (
    <>
      <FloatingHeaderFade height={fadeHeight} />

      <View
        layout={{
          position: 'absolute',
          top: topY,
          left: centerInset,
          right: centerInset,
          alignItems: 'center',
        }}
      >
        <FloatingPill layout={{ maxWidth: '100%' }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: spacing.lg,
              gap: spacing.sm,
              maxWidth: '100%',
            }}
          >
            <View
              layout={{ width: 6, height: 6 }}
              style={{ background: colors.primary, cornerRadius: radii.full }}
            />
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              Asistente
            </Text>
          </View>
        </FloatingPill>
      </View>

      <View
        layout={{
          position: 'absolute',
          top: topY,
          left: spacing.pageMargin,
        }}
      >
        <FloatingIconButton
          icon={icons.close}
          accessibilityLabel="Cerrar asistente"
          onPress={onClose}
        />
      </View>

      <View
        layout={{
          position: 'absolute',
          top: topY,
          right: spacing.pageMargin,
        }}
      >
        <FloatingIconButton
          icon={icons.plus}
          accessibilityLabel="Nueva conversación"
          disabled={!canReset}
          onPress={onNew}
        />
      </View>
    </>
  )
}
