import { Image, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import { useTheme } from '../../../theme/tokens'
import { CHAT_BUTTON_SIZE } from './chatLayout'

export interface ChatHeaderProps {
  onClose: () => void
  onNew: () => void
  canReset: boolean
}

export function ChatHeader({ onClose, onNew, canReset }: ChatHeaderProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const top = insets.top + 6

  return (
    <View
      layout={{
        paddingTop: top,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.lg,
      }}
      style={{ background: colors.background }}
    >
      <View
        layout={{
          height: CHAT_BUTTON_SIZE,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <View layout={{ width: 84, alignItems: 'flex-start' }}>
          <Button
            variant="icon"
            accessibilityLabel="Cerrar asistente"
            onPress={onClose}
            leftIcon={
              <Image
                image={icons.close}
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface }}
              />
            }
          />
        </View>

        <View
          layout={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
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
          >
            Asistente
          </Text>
        </View>

        <View layout={{ width: 84, alignItems: 'flex-end' }}>
          <Button
            variant="icon"
            accessibilityLabel="Nueva conversación"
            disabled={!canReset}
            onPress={onNew}
            leftIcon={
              <Image
                image={icons.plus}
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface }}
              />
            }
          />
        </View>
      </View>
    </View>
  )
}
