import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { type FieldQuickAction, QuickActionMenu, QuickActionTrigger } from './FieldQuickSelect'

export interface SelectOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly detail?: string
}

export interface SelectFieldProps<T extends string> {
  label: string
  options: ReadonlyArray<SelectOption<T>>
  value: T
  onChange: (value: T) => void
  accessibilityLabel?: string
  hint?: string
  layout?: LayoutProps
}

/** A compact label-plus-select row. The dropdown only takes height while open. */
export function SelectField<T extends string>({
  label,
  options,
  value,
  onChange,
  accessibilityLabel,
  hint,
  layout,
}: SelectFieldProps<T>) {
  const { colors, spacing, typography } = useTheme()
  const [open, setOpen] = useState(false)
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
          onToggle={() => setOpen((prev) => !prev)}
          highlightActive={false}
          accessibilityLabel={`${accessibilityLabel ?? label}: ${selected?.label ?? ''}. Abrir opciones`}
        />
      </View>

      {open ? (
        <QuickActionMenu
          actions={actions}
          onSelect={(action) => {
            action.onPress()
            setOpen(false)
          }}
        />
      ) : null}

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
