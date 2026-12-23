import { TapGestureRecognizer, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { hapticSelection } from '../../native/haptics'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  type LayoutProps,
  useTheme,
} from '../../theme/tokens'
import { useAccessibility, warnMissingAccessibilityLabel } from './useAccessibility'

export interface ToggleSwitchProps {
  value: boolean
  onValueChange: (next: boolean) => void
  disabled?: boolean
  label?: string
  accessibilityLabel?: string
  layout?: LayoutProps
}

const THUMB_TRAVEL = 20

export function ToggleSwitch({
  value,
  onValueChange,
  disabled = false,
  label,
  accessibilityLabel,
  layout,
}: ToggleSwitchProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const trackRef = useRef<ViewRef | null>(null)
  const controlRef = useRef<ViewRef | null>(null)
  const thumbRef = useRef<ViewRef | null>(null)
  const prevValueRef = useRef<boolean | undefined>(undefined)

  const valueRef = useRef(value)
  const disabledRef = useRef(disabled)
  const onValueChangeRef = useRef(onValueChange)
  valueRef.current = value
  disabledRef.current = disabled
  onValueChangeRef.current = onValueChange
  const toggleValue = useCallback(() => {
    if (disabledRef.current) return
    hapticSelection()
    onValueChangeRef.current(!valueRef.current)
  }, [])
  const accessibleLabel = accessibilityLabel ?? label
  warnMissingAccessibilityLabel('ToggleSwitch', accessibleLabel)
  useAccessibility(controlRef, accessibleLabel, 'switch', !disabled, value, toggleValue)

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.isEnabled = !disabled
    tapGesture.onTap = toggleValue
  }, [disabled, tapGesture, toggleValue])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  useLayoutEffect(() => {
    const thumb = thumbRef.current
    const track = trackRef.current
    if (!thumb || !track) return

    const targetX = value ? THUMB_TRAVEL : 0
    if (prevValueRef.current === undefined) {
      thumb.setTranslation(targetX, 0, 0)
    } else if (prevValueRef.current !== value) {
      track
        .animateSpring(0.22, 0.85, () => {
          thumb.setTranslation(targetX, 0, 0)
        })
        .startAnimation()
    }
    prevValueRef.current = value
  }, [value])

  const switchControl = (
    <View
      ref={trackRef}
      isUserInteractionEnabled={!disabled}
      layout={{
        width: 48,
        height: 28,
        padding: 3,
        justifyContent: 'center',
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: value ? colors.primary : colors.surfaceContainerHigh,
        cornerRadius: radii.full,
        opacity: disabled ? 0.45 : 1,
        ...hairlineBorderStyle(colors, value ? colors.primary : colors.outlineVariant),
      }}
    >
      <View
        ref={thumbRef}
        layout={{
          width: 20,
          height: 20,
        }}
        style={{
          background: value ? colors.onPrimary : colors.surface,
          cornerRadius: radii.full,
        }}
      />
    </View>
  )

  if (!label) {
    return (
      <View
        ref={controlRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled={!disabled}
        layout={{ minHeight: 44, justifyContent: 'center', ...layout }}
      >
        {switchControl}
      </View>
    )
  }

  return (
    <View
      ref={controlRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!disabled}
      layout={{
        flexDirection: 'row',
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        ...layout,
      }}
    >
      <Text
        color={colors.onSurface}
        fontSize={typography.bodyMd.fontSize}
        lineHeight={typography.bodyMd.lineHeight}
        fontWeight={typography.bodyMd.fontWeight}
        layout={{ flexShrink: 1 }}
      >
        {label}
      </Text>
      {switchControl}
    </View>
  )
}
