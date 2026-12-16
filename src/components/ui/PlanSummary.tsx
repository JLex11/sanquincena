import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { IconTile } from './TabSurface'
import { useAccessibility } from './useAccessibility'
import { useDisclosureChevron } from './useDisclosureChevron'
import { usePressFeedback } from './usePressFeedback'
import { useValuePulse } from './useValuePulse'

export function PlanAmount({
  label,
  value,
  icon,
  hint,
  hero = false,
  pulse = false,
}: {
  label: string
  value: string
  icon?: IconName
  hint?: string
  hero?: boolean
  /** Pulses the value after a short debounce when it changes in place. */
  pulse?: boolean
}) {
  const { colors, fonts, fontScale, spacing, typography } = useTheme()
  const length = value.length * fontScale
  const valueRef = useRef<ViewRef | null>(null)
  const [pulseValue, setPulseValue] = useState(value)
  useEffect(() => {
    if (!pulse) return
    const timer = setTimeout(() => setPulseValue(value), 180)
    return () => clearTimeout(timer)
  }, [pulse, value])
  useValuePulse(valueRef, { value: pulseValue, enabled: pulse })
  return (
    <View layout={{ gap: spacing.xs, alignItems: 'center', paddingVertical: spacing.sm }}>
      <View layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        {icon ? (
          <Icon
            name={icon}
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: colors.primary }}
          />
        ) : null}
        <Text
          {...typography.titleMd}
          layout={{ flexShrink: 1 }}
          color={hero ? colors.onSurface : colors.onSurfaceVariant}
          textAlign="center"
        >
          {label}
        </Text>
      </View>
      <View ref={valueRef} layout={{ alignItems: 'center' }}>
        <Text
          {...(length > 14
            ? typography.headlineMd
            : length > 11
              ? typography.headlineLg
              : hero
                ? typography.displayLg
                : typography.displayLgMobile)}
          font={fonts.tabularBold}
          color={hero ? colors.onSurface : colors.primary}
          textAlign="center"
        >
          {value}
        </Text>
      </View>
      {hint ? (
        <Text {...typography.bodyMd} textAlign="center" color={colors.onSurfaceVariant}>
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

export function PlanLine({
  icon,
  title,
  subtitle,
  value,
  onPress,
  warning = false,
  expanded,
}: {
  icon: IconName
  title: string
  subtitle?: string
  value?: string
  onPress?: () => void
  warning?: boolean
  expanded?: boolean
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const chevronRef = useRef<ViewRef | null>(null)
  useDisclosureChevron(chevronRef, expanded ?? false)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onPress?.(),
    enabled: !!onPress,
  })
  useAccessibility(
    viewRef,
    onPress
      ? [
          title,
          subtitle,
          value,
          expanded === undefined ? undefined : expanded ? 'Contraer' : 'Expandir',
        ]
          .filter(Boolean)
          .join(', ')
      : undefined,
    'button',
    true,
    false,
    () => onPress?.(),
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!!onPress}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: onPress || subtitle ? 62 : 44,
        paddingVertical: spacing.xs,
      }}
    >
      {onPress || subtitle ? (
        <IconTile icon={icon} warning={warning} />
      ) : (
        <Icon
          name={icon}
          layout={{ width: 20, height: 20 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      )}
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          {...(onPress || subtitle ? typography.titleMd : typography.bodyMd)}
          color={onPress || subtitle ? colors.onSurface : colors.onSurfaceVariant}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text {...typography.bodySm} color={warning ? colors.error : colors.onSurfaceVariant}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text
          layout={{ maxWidth: '50%' }}
          {...typography.bodyMd}
          textAlign="end"
          font={fonts.tabularBold}
          color={colors.onSurface}
        >
          {value}
        </Text>
      ) : null}
      {expanded !== undefined ? (
        <View ref={chevronRef} layout={{ width: 16, height: 16 }}>
          <Icon
            name="arrow"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
      ) : onPress ? (
        <Icon
          name="arrow"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      ) : null}
    </View>
  )
}
