import { Text, View } from 'nitro-ui-renderer'
import { Icon, type IconName } from '../../assets/icons'
import { Button } from '../../components/ui'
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
  title,
  detail,
  action,
  amount,
  indicator = 'arrow',
  onPress,
}: {
  icon: IconName
  title: string
  detail: string
  action?: string
  amount?: number
  indicator?: 'arrow' | 'plus' | 'arrowUp'
  onPress?: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const value = amount === undefined ? action : formatCOP(amount)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: () => onPress?.(),
    enabled: !!onPress,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    [title, detail, value].filter(Boolean).join('. '),
    onPress ? 'button' : 'text',
    true,
    false,
    () => onPress?.(),
  )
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
        name={icon}
        layout={{ width: 22, height: 22 }}
        resizeMode="contain"
        style={{ tintColor: colors.primary }}
      />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface}>
          {title}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {detail}
        </Text>
      </View>
      {value ? (
        <Text
          {...typography.titleMd}
          layout={{ maxWidth: '46%' }}
          font={amount !== undefined ? fonts.tabularBold : undefined}
          color={colors.primary}
        >
          {value}
        </Text>
      ) : null}
      {onPress ? (
        <Icon
          name={indicator}
          layout={{ width: 18, height: 18 }}
          resizeMode="contain"
          style={{ tintColor: colors.primary }}
        />
      ) : null}
    </View>
  )
}
