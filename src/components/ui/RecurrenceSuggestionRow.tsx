import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'
import { Button } from './Button'
import { Card } from './Card'

export interface RecurrenceSuggestionRowProps {
  title: string
  detail: string
  onAction: () => void
  actionLabel?: string
  onDismiss?: () => void
  dismissLabel?: string
  /** One-line evidence for the form; two lines for the expanded global row. */
  compact?: boolean
}

/**
 * Low-priority, inline suggestion. It never floats over content and never
 * steals focus: the owner decides when it is worth rendering.
 */
export function RecurrenceSuggestionRow({
  title,
  detail,
  onAction,
  actionLabel = 'Usar',
  onDismiss,
  dismissLabel,
  compact = false,
}: RecurrenceSuggestionRowProps) {
  const { colors, radii, spacing, typography } = useTheme()

  return (
    <Card
      variant="low"
      padding={compact ? spacing.sm : spacing.md}
      layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
    >
      <View
        layout={{
          width: 28,
          height: 28,
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
        style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
      >
        <Image
          image={icons.sparkle}
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.primary }}
        />
      </View>

      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={compact ? 1 : 2}
        >
          {detail}
        </Text>
      </View>

      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Button
          variant="ghost"
          size="sm"
          title={actionLabel}
          accessibilityLabel={`${actionLabel} ${title}`}
          onPress={onAction}
        />
        {onDismiss !== undefined ? (
          <Button
            variant="icon"
            leftIcon={
              <Image
                image={icons.close}
                resizeMode="contain"
                layout={{ width: 16, height: 16 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
            }
            accessibilityLabel={dismissLabel ?? `Descartar sugerencia de ${title}`}
            onPress={onDismiss}
          />
        ) : null}
      </View>
    </Card>
  )
}
