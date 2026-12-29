import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import type { IconName } from '../../assets/icons'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { type FieldQuickAction, QuickActionMenu, QuickActionTrigger } from './FieldQuickSelect'
import { SettingsRow } from './SettingsRow'

export interface SelectOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly detail?: string
}

export interface SelectFieldProps<T extends string> {
  label: string
  icon?: IconName
  options: ReadonlyArray<SelectOption<T>>
  value: T
  onChange: (value: T) => void
  onOpen?: () => void
  accessibilityLabel?: string
  hint?: string
  layout?: LayoutProps
}

/** A compact label-plus-select row. The dropdown only takes height while open. */
export function SelectField<T extends string>({
  label,
  icon,
  options,
  value,
  onChange,
  onOpen,
  accessibilityLabel,
  hint,
  layout,
}: SelectFieldProps<T>) {
  const { colors, spacing, typography } = useTheme()
  const triggerRef = useRef<ViewRef | null>(null)
  const [open, setOpen] = useState(false)
  const toggle = () => {
    if (!open) onOpen?.()
    setOpen(!open)
  }
  const selected = options.find((option) => option.value === value)

  const actions = useMemo<ReadonlyArray<FieldQuickAction>>(
    () =>
      options.map((option) => ({
        label: option.label,
        detail: option.detail,
        active: option.value === value,
        onPress: () => onChange(option.value),
      })),
    [onChange, options, value],
  )

  return (
    <View layout={{ gap: spacing.xs, ...layout }}>
      {icon ? (
        <View ref={triggerRef} layout={{ marginHorizontal: -spacing.lg }}>
          <SettingsRow
            tonal
            icon={icon}
            title={label}
            subtitle={selected?.label}
            onPress={toggle}
            isLast
          />
        </View>
      ) : (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
          }}
        >
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {label}
          </Text>
          <QuickActionTrigger
            actions={actions}
            open={open}
            onToggle={toggle}
            triggerRef={triggerRef}
            highlightActive={false}
            accessibilityLabel={`${accessibilityLabel ?? label}: ${selected?.label ?? ''}. Abrir opciones`}
          />
        </View>
      )}
      <QuickActionMenu
        actions={actions}
        open={open}
        anchorRef={triggerRef}
        onDismiss={() => setOpen(false)}
        onSelect={(action) => {
          action.onPress()
          setOpen(false)
        }}
      />

      {hint ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  )
}
