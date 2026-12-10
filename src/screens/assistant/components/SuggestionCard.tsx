import { View, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useEffect, useState } from 'react'
import { Icon } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import type { ChatCandidate, ChatSlot } from '../../../domain/chat/types'
import { formatCOP } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'
import { ChatMovementCard } from './ChatMovementCard'
import {
  amountScaleVariantAmounts,
  hasDuplicateWarning,
  safeToSpendWarningForExpense,
  type InlineDraftOverride,
} from './chatLayout'
import { InlineDraftEditor } from './InlineDraftEditor'
import { movementCardModel, type MovementCardPocketsInput } from './movementCard'

export interface SuggestionCardProps {
  candidate: ChatCandidate
  todayISO: string
  /** Commits the (possibly amount-variant) candidate shown on the card. */
  onCommit: (candidate?: ChatCandidate) => void
  /** Optional secondary action for past-tense drafts: register without paying. */
  onCommitOnly?: (candidate?: ChatCandidate) => void
  /** Opens the form prefilled with a detected recurring pattern. */
  onUseRecurrence?: () => void
  onEdit?: () => void
  canCommit?: boolean
  onIncompletePress?: () => void
  onOpenForm?: () => void
  viewRef?: RefObject<ViewRef | null>
  /** Active pockets so the card can name the movement's pocket. */
  pockets?: MovementCardPocketsInput
  /** Real candidates carrying the other ambiguous amount scales, if known. */
  amountVariantCandidates?: readonly ChatCandidate[]
  /** Applies an inline editor override for the base candidate. */
  onAdjustOverride?: (candidate: ChatCandidate, override: InlineDraftOverride) => void
  /** Most used categories offered by the inline editor. */
  categories?: readonly string[]
  /** Real safe-to-spend available amount; gates the warning pill only. */
  availableToSpend?: number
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

/** Live preview of the movement the current text would register. */
export function SuggestionCard({
  candidate,
  todayISO,
  onCommit,
  onCommitOnly,
  onUseRecurrence,
  onEdit,
  canCommit = true,
  onIncompletePress,
  onOpenForm,
  viewRef,
  pockets,
  amountVariantCandidates,
  onAdjustOverride,
  categories,
  availableToSpend,
}: SuggestionCardProps) {
  const { colors, radii, spacing } = useTheme()
  const [duplicateArmed, setDuplicateArmed] = useState(false)
  const [selectedAmount, setSelectedAmount] = useState<number | undefined>(undefined)
  const [adjustOpen, setAdjustOpen] = useState(false)

  // Base identity (intent|amount|title, i.e. editorKey) derived from the base
  // candidate: stable across inline overrides (pocket/date/category/kind/
  // frequency) and across amount-scale picks, so a picked scale survives an
  // inline adjustment. Only a new base suggestion resets to its preferred scale.
  const editorKey = `${candidate.intent}|${candidate.draft.amount ?? ''}|${candidate.draft.title ?? ''}`
  useEffect(() => {
    setDuplicateArmed(false)
    setSelectedAmount(undefined)
  }, [editorKey])

  const draft = candidate.draft
  const variantAmounts = amountScaleVariantAmounts(draft)
  const variantByAmount = new Map<number, ChatCandidate>()
  for (const variant of amountVariantCandidates ?? []) {
    if (variant.draft.amount !== undefined) variantByAmount.set(variant.draft.amount, variant)
  }
  if (draft.amount !== undefined) variantByAmount.set(draft.amount, candidate)
  const selectedCandidate: ChatCandidate =
    selectedAmount !== undefined
      ? (variantByAmount.get(selectedAmount) ?? {
          ...candidate,
          draft: { ...draft, amount: selectedAmount },
        })
      : candidate

  const duplicate =
    canCommit && (hasDuplicateWarning(selectedCandidate) || hasDuplicateWarning(candidate))

  const handleCommit = () => {
    if (!canCommit) {
      onIncompletePress?.()
      return
    }
    // Possible duplicates take a second explicit tap, like BankMessageCard:
    // the first tap only arms «Registrar de todos modos».
    if (duplicate && !duplicateArmed) {
      setDuplicateArmed(true)
      return
    }
    onCommit(selectedCandidate)
  }
  const handleCommitOnly = () => {
    if (duplicate && !duplicateArmed) {
      setDuplicateArmed(true)
      return
    }
    onCommitOnly?.(selectedCandidate)
  }

  const onCardPress = canCommit ? handleCommit : onIncompletePress
  const registerAndPay =
    selectedCandidate.intent === 'create_movement' &&
    selectedCandidate.registrationMode === 'register_and_pay'
  const accessibilityLabel = canCommit
    ? `${registerAndPay ? 'Registrar y pagar' : 'Registrar'} ${selectedCandidate.label}` +
      (duplicateArmed ? '. Toca de nuevo para registrar de todos modos' : '')
    : onIncompletePress
      ? 'Completar registro'
      : undefined

  const isPaid = selectedCandidate.intent === 'mark_paid'
  const model = movementCardModel(selectedCandidate, todayISO, pockets)
  const baseMicroLabel = isPaid
    ? 'Pagar'
    : registerAndPay
      ? 'Registrar y pagar'
      : selectedCandidate.draft.kind === 'expense'
        ? 'Gasto'
        : 'Ingreso'
  const microSuffix = isPaid
    ? 'de tu regla'
    : registerAndPay
      ? ''
      : model.kindAssumed
        ? 'asumido'
        : 'sugerido'
  const microLabel = registerAndPay ? baseMicroLabel : `${baseMicroLabel} ${microSuffix}`
  const candidateWarning =
    canCommit && selectedCandidate.intent === 'create_movement'
      ? selectedCandidate.warning
      : undefined
  const safeWarning =
    availableToSpend !== undefined
      ? safeToSpendWarningForExpense({
          intent: selectedCandidate.intent,
          kind: selectedCandidate.draft.kind,
          amount: selectedCandidate.draft.amount,
          available: availableToSpend,
        })
      : undefined
  const warning = [safeWarning, candidateWarning].filter(Boolean).join(' · ') || undefined
  const firstMissing =
    selectedCandidate.missing[0] ??
    (selectedCandidate.draft.amount === undefined
      ? 'amount'
      : !selectedCandidate.draft.title?.trim()
        ? 'title'
        : !selectedCandidate.draft.startDateISO
          ? 'startDate'
          : selectedCandidate.draft.frequency !== 'once' &&
              selectedCandidate.draft.dayOfMonth === undefined
            ? 'frequency'
            : undefined)
  const hint = !canCommit ? getIncompleteHint(firstMissing) : undefined
  const showFormAction = !canCommit && onOpenForm !== undefined
  const showRegisterOnly = canCommit && registerAndPay && onCommitOnly !== undefined
  const showRecurrenceAction = onUseRecurrence !== undefined
  const showEditAction = onEdit !== undefined
  const showAdjustAction =
    candidate.intent === 'create_movement' && onAdjustOverride !== undefined
  const showAmountChips = variantAmounts.length > 1
  const activeAmount = selectedCandidate.draft.amount
  const pocketOptions =
    pockets === undefined
      ? undefined
      : 'pockets' in pockets
        ? pockets.pockets
        : pockets

  return (
    <View layout={{ gap: spacing.sm }}>
    <ChatMovementCard
      overline={microLabel}
      model={model}
      tone="pending"
      viewRef={viewRef}
      onPress={onCardPress}
      accessibilityLabel={accessibilityLabel}
      hint={hint}
      warning={warning}
      trailing={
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
          <Icon
            name="check"
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: canCommit ? colors.onPrimary : colors.onSurfaceVariant }}
          />
        </View>
      }
      actions={
        showAmountChips || duplicateArmed || showFormAction || showRegisterOnly || showRecurrenceAction || showEditAction || showAdjustAction ? (
          <>
            {showAmountChips
              ? variantAmounts.map((amount) => (
                  <Button
                    key={amount}
                    variant={amount === activeAmount ? 'tonal' : 'subtle'}
                    size="sm"
                    title={formatCOP(amount)}
                    accessibilityLabel={`Usar monto ${formatCOP(amount)}`}
                    onPress={() => {
                      setSelectedAmount(amount)
                      setDuplicateArmed(false)
                    }}
                  />
                ))
              : null}
            {duplicateArmed ? (
              <Button
                variant="secondary"
                size="sm"
                title="Registrar de todos modos"
                accessibilityLabel="Registrar de todos modos, es un posible duplicado"
                onPress={() => onCommit(selectedCandidate)}
              />
            ) : null}
            {showRegisterOnly ? (
              <Button
                variant="ghost"
                size="sm"
                title="Solo registrar"
                accessibilityLabel={`Solo registrar ${selectedCandidate.label} sin pagar`}
                onPress={handleCommitOnly}
              />
            ) : null}
            {showRecurrenceAction ? (
              <Button
                variant="ghost"
                size="sm"
                title="Crear recurrente"
                accessibilityLabel={`Crear movimiento recurrente ${
                  selectedCandidate.draft.title?.trim() || selectedCandidate.label
                }`}
                onPress={onUseRecurrence}
              />
            ) : null}
            {showFormAction ? (
              <Button variant="ghost" size="sm" title="Abrir formulario" onPress={onOpenForm} />
            ) : null}
            {showAdjustAction ? (
              <Button
                variant={adjustOpen ? 'tonal' : 'ghost'}
                size="sm"
                title={adjustOpen ? 'Listo' : 'Ajustar'}
                accessibilityLabel={adjustOpen ? 'Cerrar ajustes' : 'Ajustar sugerencia'}
                onPress={() => setAdjustOpen((open) => !open)}
              />
            ) : null}
            {showEditAction ? (
              <Button
                variant="ghost"
                size="sm"
                title="Formulario"
                accessibilityLabel="Abrir formulario completo"
                onPress={onEdit}
              />
            ) : null}
          </>
        ) : undefined
      }
    />
    {adjustOpen && showAdjustAction ? (
      <InlineDraftEditor
        key={editorKey}
        draft={selectedCandidate.draft}
        todayISO={todayISO}
        pockets={pocketOptions}
        categories={categories}
        onChange={(override) => onAdjustOverride?.(candidate, override)}
      />
    ) : null}
    </View>
  )
}
