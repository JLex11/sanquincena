import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { QuickActionMenu, type SelectOption, useDisclosureChevron } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

interface RowProps {
  icon: IconName
  title: string
  detail?: string
  onPress: () => void
  picker?: boolean
  expanded?: boolean
  anchor?: RefObject<ViewRef | null>
  accessibilityLabel?: string
}

export function ScenarioRow({
  icon,
  title,
  detail,
  onPress,
  picker,
  expanded,
  anchor,
  accessibilityLabel,
}: RowProps) {
  const { colors, spacing, radii, typography } = useTheme()
  const chevron = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevron, expanded ?? false)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress,
    viewRef: anchor,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    accessibilityLabel ?? [title, detail].filter(Boolean).join(', '),
    'button',
    true,
    false,
    onPress,
  )
  const glyph = (
    <Icon
      name={icon}
      resizeMode="contain"
      layout={{ width: picker ? 20 : 18, height: picker ? 20 : 18 }}
      style={{ tintColor: picker ? colors.primary : colors.onSurfaceVariant }}
    />
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        minHeight: picker ? 56 : 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: picker ? spacing.md : spacing.sm,
      }}
    >
      {picker ? (
        <View
          layout={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
        >
          {glyph}
        </View>
      ) : (
        glyph
      )}
      <Text
        {...(picker ? typography.bodyLg : typography.bodyMd)}
        fontWeight="medium"
        color={colors.onSurface}
        layout={{ flex: 1 }}
        numberOfLines={2}
      >
        {title}
      </Text>
      {detail ? (
        <Text
          {...typography.titleMd}
          color={colors.onSurface}
          layout={{ maxWidth: '58%' }}
          numberOfLines={2}
          textAlign="end"
        >
          {detail}
        </Text>
      ) : null}
      <View ref={chevron} layout={{ width: 16, height: 16 }}>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>
    </View>
  )
}

export function ScenarioSelect<T extends string>({
  icon,
  title,
  detail,
  options,
  value,
  onChange,
}: {
  icon: IconName
  title: string
  detail?: string
  options: readonly SelectOption<T>[]
  value: T
  onChange: (value: T) => void
}) {
  const anchor = useRef<ViewRef | null>(null)
  const [open, setOpen] = useState(false)
  const actions = options.map((option) => ({
    id: option.value,
    label: option.label,
    detail: option.detail,
    active: option.value === value,
    onPress: () => onChange(option.value),
  }))
  return (
    <View>
      <ScenarioRow
        icon={icon}
        title={title}
        detail={detail ?? options.find((o) => o.value === value)?.label ?? 'Seleccionar'}
        anchor={anchor}
        expanded={open}
        onPress={() => setOpen((v) => !v)}
      />
      <QuickActionMenu
        anchorRef={anchor}
        open={open}
        actions={actions}
        onDismiss={() => setOpen(false)}
        onSelect={(action) => {
          setOpen(false)
          action.onPress()
        }}
      />
    </View>
  )
}
