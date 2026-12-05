import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../assets/icons'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  safeBoxShadow,
  useTheme,
} from '../../theme/tokens'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export interface FieldQuickAction {
  readonly label: string
  readonly detail?: string
  readonly active?: boolean
  readonly disabled?: boolean
  readonly onPress: () => void
}

export interface QuickActionTriggerProps {
  actions: ReadonlyArray<FieldQuickAction>
  open: boolean
  onToggle: () => void
  accessibilityLabel?: string
  /** Uses the primary tone when an action is active. Select fields keep it neutral. */
  highlightActive?: boolean
  icon?: (typeof icons)[keyof typeof icons]
  inline?: boolean
  showActiveLabel?: boolean
  layout?: LayoutProps
}

/** Compact select-style trigger that lives inside a field's input row. */
export function QuickActionTrigger({
  actions,
  open,
  onToggle,
  accessibilityLabel,
  highlightActive = true,
  icon,
  inline = false,
  showActiveLabel = true,
  layout,
}: QuickActionTriggerProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const active = actions.find((action) => action.active)
  const highlighted = highlightActive && active !== undefined
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: onToggle,
    pressedScale: 0.95,
  })

  useAccessibility(viewRef, accessibilityLabel ?? 'Abrir opciones', 'button', true, open, onToggle)

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        minHeight: 44,
        paddingHorizontal: spacing.sm,
        flexShrink: 0,
        ...layout,
      }}
      style={{
        background: inline
          ? colors.surfaceContainerLow
          : highlighted
            ? colors.primaryContainer
            : colors.surfaceContainer,
        cornerRadius: radii.full,
      }}
    >
      {icon ? (
        <Image
          image={icon}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: highlighted ? colors.onPrimaryContainer : colors.onSurfaceVariant }}
        />
      ) : null}
      <Text
        color={
          inline
            ? colors.onSurfaceVariant
            : highlighted
              ? colors.onPrimaryContainer
              : colors.onSurfaceVariant
        }
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
      >
        {(showActiveLabel ? active?.label : undefined) ?? 'Atajos'}
      </Text>
      <Image
        image={icons.arrow}
        resizeMode="contain"
        layout={{ width: 12, height: 12 }}
        style={{
          tintColor: inline
            ? colors.onSurfaceVariant
            : highlighted
              ? colors.onPrimaryContainer
              : colors.onSurfaceVariant,
          rotate: open ? -90 : 90,
        }}
      />
    </View>
  )
}

interface QuickActionRowProps {
  action: FieldQuickAction
  onSelect: (action: FieldQuickAction) => void
}

function QuickActionRow({ action, onSelect }: QuickActionRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onSelect(action),
    pressedScale: 0.985,
  })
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
        minHeight: 40,
        paddingHorizontal: spacing.sm,
        paddingVertical: 6,
      }}
      style={{ cornerRadius: radii.sm }}
    >
      <View layout={{ flex: 1, gap: 1 }}>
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

export interface QuickActionMenuProps {
  actions: ReadonlyArray<FieldQuickAction>
  onSelect: (action: FieldQuickAction) => void
  layout?: LayoutProps
}

/** Dropdown panel rendered below its field. It only takes height while open. */
export function QuickActionMenu({ actions, onSelect, layout }: QuickActionMenuProps) {
  const { colors, isDark, radii, spacing } = useTheme()
  const shadow = safeBoxShadow([
    {
      offsetX: 0,
      offsetY: 6,
      blurRadius: 18,
      color: isDark ? '#00000060' : '#00000018',
    },
  ])

  return (
    <View
      layout={{
        gap: 2,
        padding: spacing.xs,
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background: colors.surface,
        cornerRadius: radii.md,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
        ...(shadow ? { boxShadow: shadow } : {}),
      }}
    >
      {actions.map((action) => (
        <QuickActionRow key={action.label} action={action} onSelect={onSelect} />
      ))}
    </View>
  )
}
