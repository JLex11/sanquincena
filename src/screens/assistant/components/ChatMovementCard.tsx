import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, type RefObject, useRef } from 'react'
import { Icon } from '../../../assets/icons'
import { Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import { useTheme } from '../../../theme/tokens'
import {
  compactMetaParts,
  type MovementCardMetaPart,
  type MovementCardModel,
  type AssistantMovementCardModel,
} from './movementCard'

export type ChatCardTone = 'pending' | 'done' | 'muted'

export interface ChatMovementCardProps {
  /** State line above the amount: «Registrar y pagar», «Registrado y pagado»… */
  overline: string
  model: AssistantMovementCardModel | MovementCardModel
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
  /**
   * Dock-preview rendering: overline + amount on one row, title and meta on
   * single truncated lines. The committed receipt keeps the full layout;
   * the preview is transient and sits above the composer + keyboard.
   */
  compact?: boolean
}

function MetaLine({ parts }: { parts: readonly MovementCardMetaPart[] }) {
  const { colors, typography } = useTheme()
  // One Text instead of a View + separator + Text per part: this row is bound
  // synchronously when a receipt is inserted.
  const label = parts.map((part) => part.text).join(' · ')

  return (
    <Text
      color={colors.onSurfaceVariant}
      fontSize={typography.bodySm.fontSize}
      lineHeight={typography.bodySm.lineHeight}
      fontWeight={typography.bodySm.fontWeight}
      numberOfLines={2}
    >
      {label}
    </Text>
  )
}

function WarningPill({ text, compact = false }: { text: string; compact?: boolean }) {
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
      <Icon
        name="alert"
        resizeMode="contain"
        layout={{ width: 14, height: 14 }}
        style={{ tintColor: colors.onWarningContainer }}
      />
      <Text
        color={colors.onWarningContainer}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={compact ? 1 : 2}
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
  compact = false,
}: ChatMovementCardProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const fallbackRef = useRef<ViewRef | null>(null)
  const cardRef = viewRef ?? fallbackRef
  const { viewRef: summaryRef, gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onPress),
    onPress: () => onPress?.(),
    pressedScale: 0.99,
  })
  useAccessibility(summaryRef, accessibilityLabel, 'button', Boolean(onPress), false, () =>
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

  // Models built with the active pockets carry the pocket in metaParts; a
  // model that only carries pocketLabel (built by older callers) still shows
  // it, assumed pockets included, instead of dropping it silently.
  const pocketFields = model as AssistantMovementCardModel
  const pocketText = pocketFields.pocketLabel
    ? pocketFields.pocketAssumed
      ? `${pocketFields.pocketLabel} · asumido`
      : pocketFields.pocketLabel
    : undefined
  const hasPocketPart =
    pocketText !== undefined &&
    model.metaParts.some(
      (part) => part.text === pocketFields.pocketLabel || part.text === pocketText,
    )
  const visibleMetaParts: MovementCardMetaPart[] =
    pocketText !== undefined && !hasPocketPart
      ? [{ text: pocketText, muted: pocketFields.pocketAssumed === true }, ...model.metaParts]
      : model.metaParts

  const actionsRow = actions ? (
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
  ) : null

  if (compact) {
    const metaText = compactMetaParts(visibleMetaParts)
      .map((part) => part.text)
      .join(' · ')
    return (
      <Card
        variant="surface"
        padding={spacing.md}
        viewRef={cardRef}
        layout={{ flexDirection: 'column', gap: spacing.xxs }}
        style={dimmed ? { opacity: 0.55 } : undefined}
      >
        <View
          ref={summaryRef}
          gestureRecognizers={gestureRecognizers}
          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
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
              <Text
                color={amountColor}
                font={fonts.tabularBold}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                numberOfLines={1}
              >
                {model.amountLabel}
              </Text>
            </View>

            <Text
              color={titleColor}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
              numberOfLines={1}
            >
              {model.title}
            </Text>

            {metaText ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={1}
              >
                {metaText}
              </Text>
            ) : null}

            {hint ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={1}
              >
                {hint}
              </Text>
            ) : null}

            {warning ? <WarningPill text={warning} compact /> : null}
          </View>

          {trailing}
        </View>

        {actionsRow}
      </Card>
    )
  }

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      viewRef={cardRef}
      layout={{ flexDirection: 'column', gap: spacing.sm }}
      style={dimmed ? { opacity: 0.55 } : undefined}
    >
      <View
        ref={summaryRef}
        gestureRecognizers={gestureRecognizers}
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
      >
        <View layout={{ flex: 1, gap: spacing.xs }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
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

          <MetaLine parts={visibleMetaParts} />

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

      {actionsRow}
    </Card>
  )
}
