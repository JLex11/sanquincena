import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { IconTile } from './TabSurface'
import { ToggleSwitch } from './ToggleSwitch'
import { useAccessibility } from './useAccessibility'
import { useDisclosureChevron } from './useDisclosureChevron'
import { usePressFeedback } from './usePressFeedback'

export interface SettingsRowProps {
  title: string
  icon?: IconName
  /** One-line supporting text. Long explanations belong in the destination sheet. */
  subtitle?: string
  /** Current value shown before the chevron/switch, e.g. `3 activos`. */
  value?: string
  destructive?: boolean
  tonal?: boolean
  isLast?: boolean
  /** Makes the title area tappable. With a switch, only the title area presses. */
  onPress?: () => void
  /** Marks an inline disclosure as open and animates the chevron. */
  expanded?: boolean
  switchValue?: boolean
  onSwitchChange?: (next: boolean) => void
  switchAccessibilityLabel?: string
}

/**
 * One compact settings row: optional icon, title (+ optional one-line
 * subtitle), then either a value with chevron, a switch, or both (chevron on
 * the title area, switch at the trailing edge).
 */
export function SettingsRow({
  title,
  icon,
  subtitle,
  value,
  destructive = false,
  tonal = false,
  isLast = false,
  onPress,
  expanded,
  switchValue,
  onSwitchChange,
  switchAccessibilityLabel,
}: SettingsRowProps) {
  const { colors, spacing, typography } = useTheme()
  const hasSwitch = switchValue !== undefined && onSwitchChange !== undefined
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onPress?.(),
    enabled: Boolean(onPress),
    pressedScale: 0.985,
  })
  const chevronRef = useRef<ViewRef | null>(null)
  const isDisclosure = expanded !== undefined
  useDisclosureChevron(chevronRef, expanded ?? false)
  const disclosureState = isDisclosure ? (expanded ? ', expandido' : ', contraído') : ''
  useAccessibility(
    viewRef,
    onPress
      ? `${title}${value ? `. ${value}` : ''}${subtitle ? `. ${subtitle}` : ''}${disclosureState}`
      : undefined,
    'button',
    true,
    expanded ?? false,
    () => onPress?.(),
  )

  const showChevron = Boolean(onPress) || isDisclosure

  return (
    <View>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing.lg,
          paddingVertical: tonal ? spacing.xs : spacing.md,
          gap: spacing.md,
        }}
      >
        <View
          ref={viewRef}
          gestureRecognizers={gestureRecognizers}
          isUserInteractionEnabled={Boolean(onPress)}
          layout={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            minHeight: 44,
          }}
        >
          {icon && tonal && !destructive ? (
            <IconTile icon={icon} />
          ) : icon ? (
            <Icon
              name={icon}
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: destructive ? colors.error : colors.onSurfaceVariant }}
            />
          ) : null}
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={destructive ? colors.error : colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={2}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={2}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          {value ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
              numberOfLines={1}
            >
              {value}
            </Text>
          ) : null}
          {showChevron ? (
            isDisclosure ? (
              <View ref={chevronRef} layout={{ width: 16, height: 16 }}>
                <Icon
                  name="arrow"
                  resizeMode="contain"
                  layout={{ width: 16, height: 16 }}
                  style={{ tintColor: colors.onSurfaceVariant }}
                />
              </View>
            ) : (
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
            )
          ) : null}
        </View>

        {hasSwitch ? (
          <ToggleSwitch
            value={switchValue}
            onValueChange={onSwitchChange}
            accessibilityLabel={switchAccessibilityLabel ?? title}
          />
        ) : null}
      </View>

      {!isLast ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
}
