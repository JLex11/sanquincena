import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, type RefObject, useRef } from 'react'
import { Icon } from '../../../assets/icons'
import { Card } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import { useTheme } from '../../../theme/tokens'
import { type MovementCardModel, movementMetaLabel } from './movementCard'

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
  /** Secondary actions stay outside the summary's commit gesture. */
  actions?: ReactNode
  hint?: string
  warning?: string
  dimmed?: boolean
  /**
   * Dock-preview rendering: overline + amount on one row, single-line title
   * and wrapping metadata. The committed receipt keeps the full layout;
   * the preview is transient and sits above the composer + keyboard.
   */
  compact?: boolean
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
  const glyphColor = model.amountTone === 'positive' ? colors.primary : colors.tertiary
  const meta = movementMetaLabel(model.metaParts)
  const hasAssumptions =
    (tone === 'done' && model.kindAssumed) || model.metaParts.some((part) => part.assumed)
  const amountStyle = compact ? typography.headlineMd : typography.headlineLg
  const titleStyle = compact ? typography.titleMd : typography.titleLg
  const amount = (
    <Text
      color={amountColor}
      font={fonts.tabularBold}
      fontSize={amountStyle.fontSize}
      lineHeight={amountStyle.lineHeight}
      numberOfLines={1}
    >
      {model.amountLabel}
    </Text>
  )
  return (
    <Card
      variant={compact ? 'low' : 'surface'}
      padding={compact ? spacing.sm : spacing.lg}
      viewRef={cardRef}
      layout={{ gap: spacing.sm }}
      style={dimmed ? { opacity: 0.8 } : undefined}
    >
      <View
        ref={summaryRef}
        gestureRecognizers={gestureRecognizers}
        layout={{ gap: compact ? spacing.xxs : spacing.sm }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {tone !== 'muted' ? (
            <View
              layout={{ width: 8, height: 8 }}
              style={{ background: glyphColor, cornerRadius: radii.full }}
            />
          ) : null}
          <Text
            color={
              model.amountTone === 'positive' && tone !== 'muted'
                ? colors.primary
                : colors.onSurfaceVariant
            }
            {...typography.labelMd}
            numberOfLines={2}
            layout={{ flex: 1 }}
          >
            {overline.toUpperCase()}
          </Text>
          {compact ? amount : null}
          {trailing}
        </View>
        {!compact ? amount : null}
        <Text color={titleColor} {...titleStyle} numberOfLines={compact ? 1 : 2}>
          {model.title}
        </Text>
        {meta ? (
          <Text
            color={colors.onSurfaceVariant}
            {...typography.bodySm}
            numberOfLines={compact ? 2 : undefined}
          >
            {meta}
          </Text>
        ) : null}
        {hasAssumptions ? (
          <Text color={colors.onSurfaceVariant} {...typography.labelSm}>
            {compact ? '* Datos asumidos' : '* Datos asumidos al registrar'}
          </Text>
        ) : null}
        {hint ? (
          <Text
            color={colors.onSurfaceVariant}
            {...typography.bodySm}
            numberOfLines={compact ? 1 : undefined}
          >
            {hint}
          </Text>
        ) : null}
        {warning ? <WarningPill text={warning} compact={compact} /> : null}
      </View>
      {actions ? (
        <View
          layout={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: compact ? 'flex-start' : 'space-between',
            alignItems: 'center',
            gap: spacing.xs,
          }}
        >
          <View
            layout={{ width: '100%', height: 1 }}
            style={{ background: colors.outlineVariant }}
          />
          {actions}
        </View>
      ) : null}
    </Card>
  )
}
