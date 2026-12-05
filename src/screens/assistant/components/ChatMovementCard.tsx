import { Image, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, type RefObject, useRef } from 'react'
import { icons } from '../../../assets/icons'
import { Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { useTheme } from '../../../theme/tokens'
import type { MovementCardMetaPart, MovementCardModel } from './movementCard'

export type ChatCardTone = 'pending' | 'done' | 'muted'

export interface ChatMovementCardProps {
  /** State line above the amount: «Registrar y pagar», «Registrado y pagado»… */
  overline: string
  model: MovementCardModel
  tone: ChatCardTone
  viewRef?: RefObject<ViewRef | null>
  onPress?: () => void
  accessibilityLabel?: string
  /** Slot at the end of the summary row, such as the commit button. */
  trailing?: ReactNode
  /** Secondary actions, aligned to the trailing edge under the summary. */
  actions?: ReactNode
  hint?: string
  warning?: string
  dimmed?: boolean
}

function MetaLine({ parts }: { parts: readonly MovementCardMetaPart[] }) {
  const { colors, typography } = useTheme()

  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
      {parts.map((part, index) => (
        <View
          key={part.text}
          layout={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}
        >
          {index > 0 ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {' · '}
            </Text>
          ) : null}
          <Text
            color={part.muted ? colors.onSurfaceVariant : colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {part.text}
          </Text>
        </View>
      ))}
    </View>
  )
}

function WarningPill({ text }: { text: string }) {
  const { colors, radii, spacing, typography } = useTheme()

  return (
    <View
      layout={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.sm,
        paddingVertical: 6,
      }}
      style={{ background: colors.warningContainer, cornerRadius: radii.md }}
    >
      <Image
        image={icons.alert}
        resizeMode="contain"
        layout={{ width: 14, height: 14 }}
        style={{ tintColor: colors.onWarningContainer }}
      />
      <Text
        color={colors.onWarningContainer}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={2}
        layout={{ flexShrink: 1 }}
      >
        {text}
      </Text>
    </View>
  )
}

/**
 * Movement surface shared by the live preview and the receipt it becomes. Both
 * render the same amount, title and meta, so committing reads as the same card
 * changing state; the receipt animates from the preview frame into the list.
 */
export function ChatMovementCard({
  overline,
  model,
  tone,
  viewRef,
  onPress,
  accessibilityLabel,
  trailing,
  actions,
  hint,
  warning,
  dimmed = false,
}: ChatMovementCardProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const fallbackRef = useRef<ViewRef | null>(null)
  const cardRef = viewRef ?? fallbackRef
  useAccessibility(cardRef, accessibilityLabel, 'button', Boolean(onPress), false, () =>
    onPress?.(),
  )

  const amountColor =
    model.amountTone === 'positive'
      ? colors.primary
      : model.amountTone === 'muted'
        ? colors.onSurfaceVariant
        : colors.onSurface
  const titleColor = model.titleMuted ? colors.onSurfaceVariant : colors.onSurface
  const glyphColor =
    tone === 'muted' || model.kindAssumed ? colors.onSurfaceVariant : colors.primary

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      onPress={onPress}
      viewRef={cardRef}
      layout={{ flexDirection: 'column', gap: spacing.sm }}
      style={dimmed ? { opacity: 0.55 } : undefined}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View layout={{ flex: 1, gap: spacing.xs }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {tone === 'muted' ? null : (
              <View
                layout={{ width: 6, height: 6 }}
                style={{ background: glyphColor, cornerRadius: radii.full }}
              />
            )}
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {overline}
            </Text>
          </View>

          <Text
            color={amountColor}
            font={fonts.tabularBold}
            fontSize={typography.headlineLg.fontSize}
            lineHeight={typography.headlineLg.lineHeight}
            numberOfLines={1}
          >
            {model.amountLabel}
          </Text>

          <Text
            color={titleColor}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={2}
          >
            {model.title}
          </Text>

          <MetaLine parts={model.metaParts} />

          {hint ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={2}
            >
              {hint}
            </Text>
          ) : null}

          {warning ? <WarningPill text={warning} /> : null}
        </View>

        {trailing}
      </View>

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
