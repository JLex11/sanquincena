import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { useMenuRowEntrance } from './PopupMenu'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export interface FieldQuickAction {
  /** Stable identity for repeated labels, such as scheduled occurrences. */
  readonly id?: string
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
  const disabled = Boolean(action.disabled)
  const select = () => {
    if (!disabled) onSelect(action)
  }
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: select,
    enabled: !disabled,
    pressedScale: 0.985,
  })
  useMenuRowEntrance(viewRef, index)
  useAccessibility(
    viewRef,
    [action.label, action.id && action.detail, action.active && 'seleccionado']
      .filter(Boolean)
      .join(', '),
    'button',
    !disabled,
    action.active ?? false,
    select,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={disabled ? undefined : gestureRecognizers}
      isUserInteractionEnabled={!disabled}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        minHeight: 44,
        paddingHorizontal: spacing.sm,
        paddingVertical: 6,
      }}
      // Same row radius as the other anchored menus: 16 panel − 4 padding = 12.
      style={{ cornerRadius: radii.md, opacity: disabled ? 0.45 : 1 }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={disabled ? colors.onSurfaceVariant : colors.onSurface}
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
      {action.active && !disabled ? (
        <Icon
          name="check"
          resizeMode="contain"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  )
}
