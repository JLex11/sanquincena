import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { useMenuRowEntrance } from './PopupMenu'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export interface FieldQuickAction {
  readonly label: string
  readonly detail?: string
  readonly active?: boolean
  readonly disabled?: boolean
  readonly onPress: () => void
}

export interface QuickActionRowProps {
  action: FieldQuickAction
  index: number
  onSelect: (action: FieldQuickAction) => void
}

/** One row of a field's quick-action menu, staggered in after the panel. */
export function QuickActionRow({ action, index, onSelect }: QuickActionRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onSelect(action),
    pressedScale: 0.985,
  })
  useMenuRowEntrance(viewRef, index)
  useAccessibility(
    viewRef,
    `${action.label}${action.active ? ', seleccionado' : ''}`,
    'button',
    true,
    action.active ?? false,
    () => onSelect(action),
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 44,
        paddingHorizontal: spacing.sm,
        paddingVertical: 6,
      }}
      // Same row radius as the other anchored menus: 16 panel − 4 padding = 12.
      style={{ cornerRadius: radii.md }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={action.active ? 'semibold' : typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          {action.label}
        </Text>
        {action.detail ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {action.detail}
          </Text>
        ) : null}
      </View>
      {action.active ? (
        <Image
          image={icons.check}
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  )
}
