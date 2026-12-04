import { Image, Text, View } from 'nitro-ui-renderer'
import { icons } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import type { ChatCandidate, ChatSlot, MovementDraft } from '../../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../../theme/tokens'

export interface SuggestionCardProps {
  candidate: ChatCandidate
  compact: boolean
  todayISO: string
  onCommit: () => void
  /** Optional secondary action for past-tense drafts: register without paying. */
  onCommitOnly?: () => void
  onEdit?: () => void
  canCommit?: boolean
  onIncompletePress?: () => void
  onOpenForm?: () => void
}

interface MetaPart {
  text: string
  muted: boolean
}

function getFrequencyLabel(frequency: MovementDraft['frequency']): string | undefined {
  switch (frequency) {
    case 'monthly':
      return 'mensual'
    case 'semiannual':
      return 'semestral'
    case 'monthly_buffer':
      return 'colchón'
    case 'once':
      return undefined
  }
}

function getMetaParts(
  draft: MovementDraft,
  isPaid: boolean,
  dateLabel: string,
  dateKnown: boolean,
): MetaPart[] {
  if (isPaid) {
    return [
      { text: 'Pago programado', muted: false },
      { text: dateLabel, muted: !dateKnown },
    ]
  }

  const parts: MetaPart[] = [
    draft.category
      ? { text: draft.category, muted: false }
      : { text: 'Sin categoría', muted: true },
    { text: dateLabel, muted: !dateKnown },
  ]

  if (draft.frequency === 'once') {
    if (draft.provenance.frequency === 'default') {
      parts.push({ text: 'única', muted: true })
    }
  } else {
    const frequencyLabel = getFrequencyLabel(draft.frequency)
    if (frequencyLabel) {
      parts.push({
        text: frequencyLabel,
        muted: draft.provenance.frequency !== 'explicit',
      })
    }
  }

  return parts
}

function getIncompleteHint(slot: ChatSlot | undefined): string {
  switch (slot) {
    case 'amount':
      return 'Falta el monto para registrarlo'
    case 'title':
      return 'Falta el nombre para registrarlo'
    case 'startDate':
      return 'Falta la fecha para registrarlo'
    case 'frequency':
      return 'Falta la frecuencia para registrarlo'
    default:
      return 'Completa los datos para registrarlo'
  }
}

interface MetaLineProps {
  parts: readonly MetaPart[]
}

function MetaLine({ parts }: MetaLineProps) {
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

interface WarningPillProps {
  text: string
}

function WarningPill({ text }: WarningPillProps) {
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

export function SuggestionCard({
  candidate,
  compact,
  todayISO,
  onCommit,
  onCommitOnly,
  onEdit,
  canCommit = true,
  onIncompletePress,
  onOpenForm,
}: SuggestionCardProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const onCardPress = canCommit ? onCommit : onIncompletePress
  const registerAndPay =
    candidate.intent === 'create_movement' && candidate.registrationMode === 'register_and_pay'
  const accessibilityLabel = canCommit
    ? `${registerAndPay ? 'Registrar y pagar' : 'Registrar'} ${candidate.label}`
    : onIncompletePress
      ? 'Completar registro'
      : undefined
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: Boolean(onCardPress),
    onPress: () => onCardPress?.(),
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, accessibilityLabel, 'button', Boolean(onCardPress), false, () =>
    onCardPress?.(),
  )

  const isPaid = candidate.intent === 'mark_paid'
  const draft = candidate.draft
  const amount = draft.amount
  const amountLabel = amount === undefined ? '—' : formatCOP(amount)
  const amountMuted = amount === undefined
  const amountColor = amountMuted
    ? colors.onSurfaceVariant
    : !isPaid && draft.kind === 'income'
      ? colors.primary
      : colors.onSurface
  const hasTitle = isPaid || Boolean(draft.title?.trim())
  const title = isPaid ? candidate.ruleTitle : draft.title?.trim() || 'Sin nombre'
  const titleColor = hasTitle ? colors.onSurface : colors.onSurfaceVariant
  const dateISO = isPaid ? candidate.occurrenceDateISO : draft.startDateISO
  const dateKnown = dateISO !== undefined && (isPaid || draft.provenance.startDate !== 'default')
  const dateLabel = dateISO
    ? dateISO === todayISO
      ? 'hoy'
      : formatSpanishDate(
          dateISO,
          dateISO.slice(0, 4) === todayISO.slice(0, 4) ? 'short' : 'medium',
        )
    : 'Sin fecha'
  const kindAssumed = !isPaid && draft.provenance.kind === 'default'
  const baseMicroLabel = isPaid
    ? 'Pagar'
    : registerAndPay
      ? 'Registrar y pagar'
      : draft.kind === 'expense'
        ? 'Gasto'
        : 'Ingreso'
  const microSuffix = isPaid
    ? 'de tu regla'
    : registerAndPay
      ? ''
      : kindAssumed
        ? 'asumido'
        : 'sugerido'
  const microLabel = registerAndPay ? baseMicroLabel : `${baseMicroLabel} ${microSuffix}`
  const microColor = kindAssumed ? colors.onSurfaceVariant : colors.onSurface
  const dotColor = kindAssumed ? colors.onSurfaceVariant : colors.primary
  const metaParts = getMetaParts(draft, isPaid, dateLabel, dateKnown)
  const warning =
    canCommit && candidate.intent === 'create_movement' ? candidate.warning : undefined
  const firstMissing =
    candidate.missing[0] ??
    (draft.amount === undefined
      ? 'amount'
      : !draft.title?.trim()
        ? 'title'
        : !draft.startDateISO
          ? 'startDate'
          : draft.frequency !== 'once' && draft.dayOfMonth === undefined
            ? 'frequency'
            : undefined)
  const hint = !canCommit ? getIncompleteHint(firstMissing) : undefined

  const microRow = (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text
        color={microColor}
        fontSize={compact ? typography.labelSm.fontSize : typography.labelMd.fontSize}
        lineHeight={compact ? typography.labelSm.lineHeight : typography.labelMd.lineHeight}
        fontWeight={compact ? typography.labelSm.fontWeight : typography.labelMd.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
      >
        {microLabel}
      </Text>
      <View
        layout={{ width: 6, height: 6 }}
        style={{ background: dotColor, cornerRadius: radii.full }}
      />
    </View>
  )

  const showFormAction = !canCommit && onOpenForm !== undefined
  const showRegisterOnly = canCommit && registerAndPay && onCommitOnly !== undefined
  const showEditAction = onEdit !== undefined && !compact

  return (
    <>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled={Boolean(onCardPress)}
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          padding: spacing.lg,
          ...hairlineBorderLayout(1),
        }}
        style={{
          background: colors.surface,
          cornerRadius: radii.lg,
          ...hairlineBorderStyle(colors, colors.outlineVariant),
        }}
      >
        <View layout={{ flex: 1, gap: compact ? 2 : spacing.xs }}>
          {microRow}

          {compact ? (
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text
                color={amountColor}
                font={fonts.tabularBold}
                fontSize={typography.headlineLg.fontSize}
                lineHeight={typography.headlineLg.lineHeight}
                numberOfLines={1}
              >
                {amountLabel}
              </Text>
              <Text
                color={titleColor}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
                numberOfLines={1}
                layout={{ flexShrink: 1 }}
              >
                {title}
              </Text>
            </View>
          ) : (
            <>
              <Text
                color={amountColor}
                font={fonts.tabularBold}
                fontSize={typography.headlineLg.fontSize}
                lineHeight={typography.headlineLg.lineHeight}
                numberOfLines={1}
              >
                {amountLabel}
              </Text>
              <Text
                color={titleColor}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
                numberOfLines={2}
              >
                {title}
              </Text>
            </>
          )}

          <MetaLine parts={metaParts} />

          {hint ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={compact ? 1 : 2}
            >
              {hint}
            </Text>
          ) : null}

          {warning ? <WarningPill text={warning} /> : null}
        </View>

        <View
          isUserInteractionEnabled={false}
          layout={{
            width: 44,
            height: 44,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{
            background: canCommit ? colors.primary : colors.surfaceContainer,
            cornerRadius: radii.full,
          }}
        >
          <Image
            image={icons.check}
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: canCommit ? colors.onPrimary : colors.onSurfaceVariant }}
          />
        </View>
      </View>

      {showFormAction || showRegisterOnly || showEditAction ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            marginTop: spacing.xs,
          }}
        >
          {showRegisterOnly ? (
            <Button
              variant="ghost"
              size="sm"
              title="Solo registrar"
              accessibilityLabel={`Solo registrar ${candidate.label} sin pagar`}
              onPress={onCommitOnly}
              layout={{ alignSelf: 'flex-start' }}
            />
          ) : null}
          {showFormAction ? (
            <Button
              variant="ghost"
              size="sm"
              title="Abrir formulario"
              onPress={onOpenForm}
              layout={{ alignSelf: 'flex-start' }}
            />
          ) : null}
          {showEditAction ? (
            <Button
              variant="ghost"
              size="sm"
              title="Editar"
              onPress={onEdit}
              layout={{ alignSelf: 'flex-start' }}
            />
          ) : null}
        </View>
      ) : null}
    </>
  )
}
