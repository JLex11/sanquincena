import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useEffect, useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { useFieldActionMenuHost } from './FieldActionMenuHost'
import { PopupMenu } from './PopupMenu'
import { type FieldQuickAction, QuickActionRow } from './QuickActionRow'
import { useAccessibility } from './useAccessibility'
import { useDisclosureChevron } from './useDisclosureChevron'
import { usePressFeedback } from './usePressFeedback'

export type { FieldQuickAction } from './QuickActionRow'

export interface QuickActionTriggerProps {
  actions: ReadonlyArray<FieldQuickAction>
  open: boolean
  onToggle: () => void
  accessibilityLabel?: string
  /** Uses the primary tone when an action is active. Select fields keep it neutral. */
  highlightActive?: boolean
  icon?: IconName
  inline?: boolean
  showActiveLabel?: boolean
  fallbackLabel?: string
  /** Lets the menu anchor to this trigger when a sheet host is available. */
  triggerRef?: RefObject<ViewRef | null>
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
  fallbackLabel = 'Atajos',
  triggerRef,
  layout,
}: QuickActionTriggerProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const arrowRef = useRef<ViewRef | null>(null)
  const active = actions.find((action) => action.active)
  const highlighted = highlightActive && active !== undefined
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: onToggle,
    pressedScale: 0.95,
    viewRef: triggerRef,
  })

  useAccessibility(viewRef, accessibilityLabel ?? 'Abrir opciones', 'button', true, open, onToggle)
  useDisclosureChevron(arrowRef, open)

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
        // Inline chips live inside a 48-high field: 32 keeps 8 of breathing
        // room above and below the field border. Standalone triggers keep 44.
        minHeight: inline ? 32 : 44,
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
        <Icon
          name={icon}
          filled={highlighted}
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
        {(showActiveLabel ? active?.label : undefined) ?? fallbackLabel}
      </Text>
      <View ref={arrowRef} layout={{ width: 12, height: 12 }}>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 12, height: 12 }}
          style={{
            tintColor: inline
              ? colors.onSurfaceVariant
              : highlighted
                ? colors.onPrimaryContainer
                : colors.onSurfaceVariant,
          }}
        />
      </View>
    </View>
  )
}

export interface QuickActionMenuProps {
  actions: ReadonlyArray<FieldQuickAction>
  /** Keeps the panel mounted while it animates out, then unmounts it. */
  open: boolean
  onSelect: (action: FieldQuickAction) => void
  /** Closes the field's open state when the host dismisses without a selection. */
  onDismiss?: () => void
  /** Trigger view that anchors the panel when a sheet host is available. */
  anchorRef?: RefObject<ViewRef | null>
  layout?: LayoutProps
}

/**
 * Quick-action menu for a field. Inside a `FieldActionMenuHost` (every sheet) it
 * floats over the form without taking layout space; outside it, it falls back
 * to the inline panel below the field.
 */
export function QuickActionMenu({
  actions,
  open,
  onSelect,
  onDismiss,
  anchorRef,
  layout,
}: QuickActionMenuProps) {
  const { colors, radii, spacing } = useTheme()
  const host = useFieldActionMenuHost()
  const ownerRef = useRef({})
  const actionsRef = useRef(actions)
  const onSelectRef = useRef(onSelect)
  const onDismissRef = useRef(onDismiss)
  actionsRef.current = actions
  onSelectRef.current = onSelect
  onDismissRef.current = onDismiss

  useEffect(() => {
    if (!host) return
    if (!open) {
      host.close(ownerRef.current)
      return
    }
    const anchor = anchorRef?.current
    if (!anchor) return
    host.open(ownerRef.current, {
      anchor,
      actions: actionsRef.current,
      onSelect: (action) => onSelectRef.current(action),
      onDismiss: () => onDismissRef.current?.(),
    })
  }, [anchorRef, host, open])

  useEffect(() => {
    if (!host) return
    return () => {
      host.close(ownerRef.current)
    }
  }, [host])

  if (host) return null

  return (
    <PopupMenu
      open={open}
      origin="top-right"
      layout={{
        gap: spacing.xxs,
        padding: spacing.xs,
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background: colors.surface,
        cornerRadius: radii.lg,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      {actions.map((action, index) => (
        <QuickActionRow
          key={action.id ?? action.label}
          action={action}
          index={index}
          onSelect={onSelect}
        />
      ))}
    </PopupMenu>
  )
}
