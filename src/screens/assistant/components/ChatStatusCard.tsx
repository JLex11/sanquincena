import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, type RefObject, useRef } from 'react'
import { icons } from '../../../assets/icons'
import { Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { useTheme } from '../../../theme/tokens'

export type ChatStatusTone = 'pending' | 'done' | 'muted'

export interface ChatStatusCardProps {
  /** Small line above the summary, e.g. «Registrar y pagar» or «Registrado y pagado». */
  overline: string
  /** One-line summary shared by the live preview and the receipt. */
  label: string
  /**
   * `pending` announces the record that will be created, `done` confirms it and
   * `muted` is a done record that was undone.
   */
  tone: ChatStatusTone
  viewRef?: RefObject<ViewRef | null>
  onPress?: () => void
  accessibilityLabel?: string
  /** Slot at the end of the header row. */
  trailing?: ReactNode
  /** Secondary actions, aligned to the trailing edge under the summary. */
  actions?: ReactNode
  children?: ReactNode
  dimmed?: boolean
}

/**
 * Shared surface for the chat preview and the receipt it becomes. Both use the
 * same anatomy, padding and typography so committing a movement reads as the
 * same card changing state instead of a different card appearing.
 */
export function ChatStatusCard({
  overline,
  label,
  tone,
  viewRef,
  onPress,
  accessibilityLabel,
  trailing,
  actions,
  children,
  dimmed = false,
}: ChatStatusCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const fallbackRef = useRef<ViewRef | null>(null)
  const cardRef = viewRef ?? fallbackRef
  useAccessibility(cardRef, accessibilityLabel, 'button', Boolean(onPress), false, () =>
    onPress?.(),
  )

  const statusBackground =
    tone === 'pending'
      ? colors.primary
      : tone === 'muted'
        ? colors.surfaceContainer
        : colors.primaryContainer
  const statusColor =
    tone === 'pending'
      ? colors.onPrimary
      : tone === 'muted'
        ? colors.onSurfaceVariant
        : colors.primary

  return (
    <Card
      variant="surface"
      padding={spacing.md}
      onPress={onPress}
      viewRef={cardRef}
      layout={{ flexDirection: 'column', gap: spacing.sm }}
      style={dimmed ? { opacity: 0.55 } : undefined}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: statusBackground, cornerRadius: radii.full }}
        >
          <Image
            image={icons.check}
            resizeMode="contain"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: statusColor }}
          />
        </View>

        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
            numberOfLines={1}
          >
            {overline}
          </Text>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
            numberOfLines={2}
          >
            {label}
          </Text>
        </View>

        {trailing}
      </View>

      {children}

      {actions ? (
        <View
          layout={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: spacing.sm,
          }}
        >
          {actions}
        </View>
      ) : null}
    </Card>
  )
}
