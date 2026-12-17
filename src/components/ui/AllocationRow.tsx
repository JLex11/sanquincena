import { Text, View } from 'nitro-ui-renderer'
import { type RefObject, useRef } from 'react'
import type { IconName } from '../../assets/icons'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import { MoneyInput, type MoneyInputHandle } from '../MoneyInput'
import { FloatingIconButton } from './FloatingHeader'
import { IconTile } from './TabSurface'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

interface AllocationRowProps {
  icon: IconName
  label: string
  value: number
  onChange: (amount: number) => void
  inputRef?: RefObject<MoneyInputHandle | null>
  error?: string
  hint?: string
  selected?: boolean
  onToggle?: () => void
}

export function AllocationRow({
  icon,
  label,
  value,
  onChange,
  inputRef,
  error,
  hint,
  selected = true,
  onToggle,
}: AllocationRowProps) {
  const { colors, spacing, radii, typography, fontScale } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onToggle?.(),
    enabled: !!onToggle,
  })
  useAccessibility(
    viewRef,
    onToggle ? `${label}, ${selected ? 'incluido, quitar' : 'sin incluir, agregar'}` : undefined,
    'button',
    true,
    false,
    () => onToggle?.(),
  )
  const localRef = useRef<MoneyInputHandle>(null)
  const ref = inputRef ?? localRef
  const stack = fontScale > 1.15 || formatCOP(value).length > 9
  return (
    <View layout={{ gap: spacing.xs }}>
      <View
        layout={{
          flexDirection: stack ? 'column' : 'row',
          alignItems: stack ? 'stretch' : 'center',
          gap: spacing.sm,
        }}
      >
        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled={!!onToggle}
          layout={{
            ...(!stack && { flex: 1 }),
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            minHeight: 44,
          }}
        >
          <IconTile icon={selected ? icon : 'plus'} filled={selected} />
          <Text
            layout={{ flex: 1 }}
            {...typography.titleMd}
            color={selected ? colors.onSurface : colors.onSurfaceVariant}
          >
            {label}
          </Text>
        </View>
        {selected ? (
          <View
            layout={{
              ...(!stack && { width: '48%' as const }),
              flexDirection: 'row',
              alignItems: 'center',
              paddingLeft: spacing.sm,
            }}
            style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
          >
            <MoneyInput
              inline
              hideClear
              ref={ref}
              layout={{ flex: 1 }}
              accessibilityLabel={label}
              value={value}
              onChangeValue={onChange}
            />
            <FloatingIconButton
              icon="edit"
              accessibilityLabel={`Editar ${label}`}
              onPress={() => ref.current?.focus()}
              surface={false}
              tintColor={colors.onSurfaceVariant}
            />
          </View>
        ) : null}
      </View>
      {selected && (error || hint) ? (
        <Text {...typography.bodySm} color={error ? colors.error : colors.onSurfaceVariant}>
          {error || hint}
        </Text>
      ) : null}
    </View>
  )
}

export function AllocationTotal({ label, value }: { label: string; value: number }) {
  const { colors, spacing, typography, fonts } = useTheme()
  return (
    <View layout={{ gap: spacing.md }}>
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          flexWrap: 'wrap',
          justifyContent: 'space-between',
        }}
      >
        <Text {...typography.titleMd} color={colors.onSurface}>
          {label}
        </Text>
        <Text
          {...typography.titleLg}
          color={value < 0 ? colors.error : colors.primary}
          font={fonts.tabularBold}
        >
          {formatCOP(value)}
        </Text>
      </View>
    </View>
  )
}
