import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { hapticSelection } from '../../native/haptics'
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
  readonly icon?: IconName
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  fullWidth?: boolean
  variant?: 'pill' | 'inset' | 'tonal'
  layout?: LayoutProps
  style?: ViewStyleProps
}

interface SegmentItemProps<T extends string> {
  option: SegmentedOption<T>
  selected: boolean
  fullWidth: boolean
  inset: boolean
  tonal: boolean
  /** Paints the selected surface. Off when a sliding indicator covers the track. */
  standalone: boolean
  onSelect: (value: T) => void
}

/** Matches the 44-high track minus the 38-high segments it holds. */
const TRACK_PADDING = 3

function SegmentItem<T extends string>({
  option,
  selected,
  fullWidth,
  inset,
  tonal,
  standalone,
  onSelect,
}: SegmentItemProps<T>) {
  const { colors, isDark, radii, spacing, typography, fontScale } = useTheme()
  const label = inset || (tonal && fontScale <= 1.1) ? typography.bodyMd : typography.labelMd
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

  const activeShadow =
    selected && standalone && !inset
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
        minHeight: inset ? 48 : tonal ? 44 : 38,
        paddingHorizontal: tonal ? 0 : inset ? spacing.xs : spacing.md,
        paddingVertical: 6,
      }}
      style={{
        cornerRadius: inset ? radii.md : radii.full,
        ...(standalone && selected && !inset
          ? {
              background: colors.surface,
              ...(activeShadow ? { boxShadow: activeShadow } : {}),
            }
          : {}),
      }}
    >
      {standalone && selected && inset ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: spacing.xs,
            bottom: spacing.xs,
            ...hairlineBorderLayout(),
          }}
          style={{
            background: isDark ? colors.surfaceContainerHigh : colors.surface,
            cornerRadius: radii.md,
            ...hairlineBorderStyle(colors),
          }}
        />
      ) : null}
      {option.icon ? (
        <Icon
          name={option.icon}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: selected ? colors.primary : colors.onSurfaceVariant }}
        />
      ) : null}
      <Text
        color={
          selected ? (inset || tonal ? colors.primary : colors.onSurface) : colors.onSurfaceVariant
        }
        fontSize={label.fontSize}
        lineHeight={label.lineHeight}
        fontWeight={selected ? 'semibold' : label.fontWeight}
        layout={(inset || tonal) && fullWidth ? { flex: 1 } : undefined}
        textAlign={inset || tonal ? 'center' : undefined}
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
  variant = 'pill',
  layout,
  style,
}: SegmentedControlProps<T>) {
  const { colors, fontScale, isDark, motion, radii, spacing } = useTheme()
  const inset = variant === 'inset'
  const tonal = variant === 'tonal'
  const rowRef = useRef<ViewRef | null>(null)
  const indicatorRef = useRef<ViewRef | null>(null)
  const [indicatorWidth, setIndicatorWidth] = useState(0)
  const placementRef = useRef<{ width: number; index: number } | null>(null)

  const handleSelect = (next: T) => {
    if (next !== value) hapticSelection()
    onChange(next)
  }

  // A single travelling pill only makes sense when every segment shares a width.
  const sliding = fullWidth && options.length > 1
  const selectedIndex = options.findIndex((option) => option.value === value)
  const labelsKey = options.map((option) => option.label).join('\u0000')

  const indicatorShadow =
    sliding && !inset
      ? safeBoxShadow([
          {
            offsetX: 0,
            offsetY: 1,
            blurRadius: 3,
            color: isDark ? '#00000038' : '#00000010',
          },
        ])
      : undefined

  // The track hugs its content when not full width, so the row is measured after
  // layout; a zero width means the native layout has not committed yet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: labels and font scale change the measured geometry without being read here.
  useLayoutEffect(() => {
    if (!sliding) {
      setIndicatorWidth(0)
      placementRef.current = null
      return
    }

    let frame: number | null = null
    let attempts = 0
    const measure = () => {
      const row = rowRef.current
      if (!row) return
      const available = row.getFrame().width - spacing.xs * (options.length - 1)
      const segment = available > 0 ? available / options.length : 0
      if (segment <= 0) {
        if (attempts < 2) {
          attempts += 1
          frame = requestAnimationFrame(measure)
        }
        return
      }
      setIndicatorWidth((current) => (Math.abs(current - segment) < 0.5 ? current : segment))
    }

    measure()
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [fontScale, labelsKey, options.length, sliding, spacing.xs, inset])

  useLayoutEffect(() => {
    const indicator = indicatorRef.current
    if (!indicator || indicatorWidth <= 0 || selectedIndex < 0) {
      // A custom amount can clear every preset. The next indicator mounts at x=0.
      placementRef.current = null
      return
    }
    const target = selectedIndex * (indicatorWidth + spacing.xs)
    const previous = placementRef.current
    placementRef.current = { width: indicatorWidth, index: selectedIndex }
    // The first placement and a re-measure snap; index changes travel.
    if (previous === null || previous.width !== indicatorWidth) {
      indicator.setTranslation(target, 0, 0)
      return
    }
    if (previous.index === selectedIndex) return
    indicator
      .animateSpring(motion.stateChange, 0.85, () => {
        indicator.setTranslation(target, 0, 0)
      })
      .startAnimation()
  }, [indicatorWidth, motion.stateChange, selectedIndex, spacing.xs])

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        ...(tonal
          ? { padding: spacing.xs }
          : inset
            ? { paddingHorizontal: spacing.xs }
            : { padding: TRACK_PADDING, ...hairlineBorderLayout(1) }),
        gap: spacing.xs,
        ...(fullWidth ? { width: '100%' } : { alignSelf: 'flex-start' }),
        ...layout,
      }}
      style={{
        background: inset ? colors.surfaceContainerLow : colors.surfaceContainer,
        cornerRadius: inset ? radii.md + spacing.xxs : radii.full,
        ...(inset || tonal ? {} : hairlineBorderStyle(colors)),
        ...style,
      }}
    >
      <View
        ref={rowRef}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          ...(fullWidth ? { flex: 1 } : {}),
        }}
      >
        {sliding && indicatorWidth > 0 && selectedIndex >= 0 ? (
          <View
            ref={indicatorRef}
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              // Keep the whole track touchable while insetting only the selected surface.
              top: inset ? spacing.xs : 0,
              left: 0,
              bottom: inset ? spacing.xs : 0,
              width: indicatorWidth,
              ...(inset ? hairlineBorderLayout() : {}),
            }}
            style={{
              background: (inset || tonal) && isDark ? colors.surfaceContainerHigh : colors.surface,
              cornerRadius: inset ? radii.md : radii.full,
              ...(inset ? hairlineBorderStyle(colors) : {}),
              ...(indicatorShadow ? { boxShadow: indicatorShadow } : {}),
            }}
          />
        ) : null}
        {options.map((option) => (
          <SegmentItem
            key={option.value}
            option={option}
            selected={option.value === value}
            fullWidth={fullWidth}
            inset={inset}
            tonal={tonal}
            standalone={!sliding || (inset && indicatorWidth <= 0)}
            onSelect={handleSelect}
          />
        ))}
      </View>
    </View>
  )
}
