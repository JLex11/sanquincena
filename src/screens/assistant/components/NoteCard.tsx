import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../../theme/tokens'

export interface NoteCardProps {
  tone?: 'neutral' | 'warning' | 'error'
  title: string
  body: string
  actionLabel?: string
  onAction?: () => void
}

export function NoteCard({ tone = 'neutral', title, body, actionLabel, onAction }: NoteCardProps) {
  const { colors, radii, spacing, typography } = useTheme()

  let background = colors.surfaceContainerLow
  let foreground = colors.onSurfaceVariant
  let borderColor: string | undefined

  if (tone === 'warning') {
    background = colors.warningContainer
    foreground = colors.onWarningContainer
    borderColor = colors.warning
  } else if (tone === 'error') {
    background = colors.errorContainer
    foreground = colors.onErrorContainer
    borderColor = colors.error
  }

  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.md,
        padding: spacing.md,
        ...(borderColor ? hairlineBorderLayout(1) : {}),
      }}
      style={{
        background,
        cornerRadius: radii.lg,
        ...(borderColor ? hairlineBorderStyle(colors, borderColor) : {}),
      }}
    >
      {tone === 'neutral' ? (
        <Text color={colors.primary} {...typography.titleLg}>
          ⓘ
        </Text>
      ) : (
        <Icon
          name={tone === 'warning' ? 'alert' : 'close'}
          resizeMode="contain"
          layout={{ width: 18, height: 18, marginTop: 1 }}
          style={{ tintColor: foreground }}
        />
      )}

      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={foreground}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
        >
          {title}
        </Text>
        <Text
          color={foreground}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={3}
        >
          {body}
        </Text>

        {actionLabel && onAction ? (
          <Button
            variant="ghost"
            size="sm"
            onPress={onAction}
            accessibilityLabel={actionLabel}
            layout={{ alignSelf: 'flex-start', marginTop: spacing.xs }}
            // Button no expone color de etiqueta; el texto entra como leftIcon para conservar el tono.
            leftIcon={
              <Text
                color={foreground}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
                numberOfLines={1}
              >
                {actionLabel}
              </Text>
            }
          />
        ) : null}
      </View>
    </View>
  )
}
