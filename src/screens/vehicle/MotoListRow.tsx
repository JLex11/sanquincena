import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { useRef } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Button, useDisclosureChevron } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'

export function MotoSectionTitle({
  title,
  label,
  onPress,
}: {
  title: string
  label: string
  onPress?: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 }}>
      <Text {...typography.headlineMd} layout={{ flex: 1 }} color={colors.onSurface}>
        {title}
      </Text>
      {onPress ? (
        <Button variant="ghost" title={label} layout={{ paddingHorizontal: 0 }} onPress={onPress} />
      ) : (
        <Text {...typography.labelLg} color={colors.primary}>
          {label}
        </Text>
      )}
    </View>
  )
}

export function MotoDivider() {
  const { colors } = useTheme()
  return <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
}

export function MotoListRow({
  icon,
  iconColor,
  highlighted = false,
  title,
  detail,
  detailTone = 'neutral',
  action,
  amount,
  indicator = 'arrow',
  expanded,
  onPress,
}: {
  icon: IconName
  iconColor?: string
  highlighted?: boolean
  title: string
  detail: string
  detailTone?: 'neutral' | 'warning' | 'error'
  action?: string
  amount?: number
  indicator?: 'arrow' | 'plus'
  expanded?: boolean
  onPress?: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const value = amount === undefined ? action : formatCOP(amount)
  const chevronRef = useRef<ViewRef | null>(null)
  const isDisclosure = expanded !== undefined
  useDisclosureChevron(chevronRef, expanded ?? false)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onPress?.(),
    enabled: !!onPress,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    [title, detail, value, highlighted ? 'Categoría seleccionada' : undefined]
      .filter(Boolean)
      .join('. '),
    onPress ? 'button' : 'text',
    true,
    isDisclosure ? expanded : false,
    () => onPress?.(),
  )
  const toneColor =
    detailTone === 'error'
      ? colors.error
      : detailTone === 'warning'
        ? colors.onWarningContainer
        : undefined
  return (
    <View
      ref={viewRef}
      gestureRecognizers={onPress ? gestureRecognizers : undefined}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 64,
        paddingVertical: spacing.sm,
      }}
    >
      <Icon
        name={highlighted ? 'check' : icon}
        layout={{ width: 22, height: 22 }}
        resizeMode="contain"
        style={{ tintColor: iconColor ?? toneColor ?? colors.primary }}
      />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={highlighted ? colors.primary : colors.onSurface}>
          {title}
        </Text>
        <Text {...typography.bodySm} color={toneColor ?? colors.onSurfaceVariant}>
          {detail}
        </Text>
      </View>
      {value ? (
        <Text
          {...typography.titleMd}
          layout={{ maxWidth: '46%' }}
          font={amount !== undefined ? fonts.tabularBold : undefined}
          color={iconColor && !highlighted ? colors.onSurface : colors.primary}
        >
          {value}
        </Text>
      ) : null}
      {onPress ? (
        isDisclosure ? (
          <View ref={chevronRef} layout={{ width: 18, height: 18 }}>
            <Icon
              name="arrow"
              layout={{ width: 18, height: 18 }}
              resizeMode="contain"
              style={{ tintColor: colors.primary }}
            />
          </View>
        ) : (
          <Icon
            name={indicator}
            layout={{ width: 18, height: 18 }}
            resizeMode="contain"
            style={{ tintColor: colors.primary }}
          />
        )
      ) : null}
    </View>
  )
}
