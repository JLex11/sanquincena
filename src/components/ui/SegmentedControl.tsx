import { Image, Text, View } from 'nitro-ui-renderer'
import { useRef } from 'react'
import type { icons } from '../../assets/icons'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  safeBoxShadow,
  useTheme,
  type ViewStyleProps,
} from '../../theme/tokens'
import { useAccessibility } from './useAccessibility'
import { usePressFeedback } from './usePressFeedback'

export interface SegmentedOption<T extends string> {
  readonly value: T
  readonly label: string
  readonly icon?: (typeof icons)[keyof typeof icons]
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  fullWidth?: boolean
  layout?: LayoutProps
  style?: ViewStyleProps
}

interface SegmentItemProps<T extends string> {
  option: SegmentedOption<T>
  selected: boolean
  fullWidth: boolean
  onSelect: (value: T) => void
}

function SegmentItem<T extends string>({
  option,
  selected,
  fullWidth,
  onSelect,
}: SegmentItemProps<T>) {
  const { colors, isDark, radii, spacing, typography } = useTheme()
  const onSelectRef = useRef(onSelect)
  const valueRef = useRef(option.value)
  onSelectRef.current = onSelect
  valueRef.current = option.value
  const { viewRef: itemRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onSelectRef.current(valueRef.current),
    pressedScale: 0.97,
  })
  useAccessibility(
    itemRef,
    `${option.label}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    false,
    () => onSelectRef.current(valueRef.current),
  )

  const activeShadow = selected
    ? safeBoxShadow([
        {
          offsetX: 0,
          offsetY: 1,
          blurRadius: 3,
          color: isDark ? '#00000038' : '#00000010',
        },
      ])
    : undefined

  return (
    <View
      ref={itemRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        ...(fullWidth ? { flex: 1 } : {}),
        flexDirection: 'row',
        gap: spacing.xs,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 38,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
      }}
      style={{
        cornerRadius: radii.full,
        ...(selected
          ? {
              background: colors.surface,
              ...(activeShadow ? { boxShadow: activeShadow } : {}),
            }
          : {}),
      }}
    >
      {option.icon ? (
        <Image
          image={option.icon}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: selected ? colors.primary : colors.onSurfaceVariant }}
        />
      ) : null}
      <Text
        color={selected ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={selected ? 'semibold' : typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {option.label}
      </Text>
    </View>
  )
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
  layout,
  style,
}: SegmentedControlProps<T>) {
  const { colors, radii, spacing } = useTheme()

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        // 3 padding keeps the 38-high segment inside a 44 track, matching the
        // height of Button and the text fields it sits next to.
        padding: 3,
        gap: spacing.xs,
        ...(fullWidth ? { width: '100%' } : { alignSelf: 'flex-start' }),
        ...hairlineBorderLayout(1),
        ...layout,
      }}
      style={{
        background: colors.surfaceContainer,
        cornerRadius: radii.full,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
        ...style,
      }}
    >
      {options.map((option) => (
        <SegmentItem
          key={option.value}
          option={option}
          selected={option.value === value}
          fullWidth={fullWidth}
          onSelect={onChange}
        />
      ))}
    </View>
  )
}
