import { Text, View } from 'nitro-ui-renderer'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

export interface CollectionChoiceProps {
  title: string
  detail: string
  selected: boolean
  onPress: () => void
}

export function CollectionChoice({ title, detail, selected, onPress }: CollectionChoiceProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `${title}, ${detail}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    selected,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 64,
        gap: spacing.md,
        padding: spacing.md,
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surfaceContainerLow,
        cornerRadius: radii.md,
      }}
    >
      <View
        layout={{
          width: 20,
          height: 20,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
        }}
        style={{
          cornerRadius: radii.full,
          borderColor: selected ? colors.primary : colors.outline,
          background: selected ? colors.primary : colors.background,
        }}
      >
        {selected ? (
          <View
            layout={{ width: 8, height: 8 }}
            style={{ cornerRadius: radii.full, background: colors.onPrimary }}
          />
        ) : null}
      </View>
      <View layout={{ flex: 1, gap: spacing.xs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight="semibold"
        >
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          {detail}
        </Text>
      </View>
    </View>
  )
}
