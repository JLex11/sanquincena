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
} from './chatLayout'
import { movementCardModel, type MovementCardPocketsInput } from './movementCard'

export interface SuggestionCardProps {
  candidate: ChatCandidate
  todayISO: string
  /** Commits the (possibly amount-variant) candidate shown on the card. */
  onCommit: (candidate?: ChatCandidate) => void
  /** Optional secondary action for past-tense drafts: register without paying. */
  onCommitOnly?: (candidate?: ChatCandidate) => void
  canCommit?: boolean
  onIncompletePress?: () => void
  viewRef?: RefObject<ViewRef | null>
  /** Active pockets so the card can name the movement's pocket. */
  pockets?: MovementCardPocketsInput
  /** Real candidates carrying the other ambiguous amount scales, if known. */
  amountVariantCandidates?: readonly ChatCandidate[]
  /**
   * Controlled amount-scale pick (batch cards): the parent owns the
   * selection so «Registrar todos» can commit it. Uncontrolled
   * (single preview) when omitted.
   */
  selectedAmount?: number
  onSelectedAmountChange?: (amount: number) => void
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

/**
 * Compact live preview of the movement the current text would register.
 * It renders in the dock above the composer, so it stays to two truncated
 * lines and only surfaces anomaly actions (ambiguous amount scales, a
 * possible duplicate, register-without-paying). Editing paths live in the
 * full form, reachable from the composer menu with this draft prefilled.
 */
export function SuggestionCard({
  candidate,
  todayISO,
  onCommit,
  onCommitOnly,
  canCommit = true,
  onIncompletePress,
  viewRef,
  pockets,
  amountVariantCandidates,
  selectedAmount: controlledSelectedAmount,
  onSelectedAmountChange,
  availableToSpend,
}: SuggestionCardProps) {
  const { colors, radii } = useTheme()
  const [duplicateArmed, setDuplicateArmed] = useState(false)
  const [amountArmed, setAmountArmed] = useState(false)
  const [internalSelectedAmount, setInternalSelectedAmount] = useState<number | undefined>(
    undefined,
  )
  const selectedAmount = controlledSelectedAmount ?? internalSelectedAmount

  // Base identity (intent|amount|title) derived from the base candidate:
  // stable across amount-scale picks, so a picked scale survives while the
  // text keeps refining the same suggestion. A new base suggestion resets
  // to its preferred scale and disarms the duplicate confirmation.
  const suggestionKey = `${candidate.intent}|${candidate.draft.amount ?? ''}|${candidate.draft.title ?? ''}`
  useEffect(() => {
    setDuplicateArmed(false)
    setAmountArmed(false)
    setInternalSelectedAmount(undefined)
  }, [suggestionKey])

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
  const needsAmountPick = variantAmounts.length > 1 && selectedAmount === undefined
  // An explicitly picked chip marks the amount as no longer ambiguous; the
  // session gate keys off this flag.
  const explicitCandidate: ChatCandidate =
    selectedAmount !== undefined
      ? { ...selectedCandidate, draft: { ...selectedCandidate.draft, ambiguousAmount: false } }
      : selectedCandidate

  const handleCommit = () => {
    if (!canCommit) {
      onIncompletePress?.()
      return
    }
    // An ambiguous amount must be picked explicitly before registering;
    // even a second tap only arms the hint, it never commits.
    if (needsAmountPick) {
      setAmountArmed(true)
      return
    }
    // Possible duplicates take a second explicit tap, like BankMessageCard:
    // the first tap only arms «Registrar de todos modos».
    if (duplicate && !duplicateArmed) {
      setDuplicateArmed(true)
      return
    }
    onCommit(explicitCandidate)
  }
  const handleCommitOnly = () => {
    if (needsAmountPick) {
      setAmountArmed(true)
      return
    }
    if (duplicate && !duplicateArmed) {
      setDuplicateArmed(true)
      return
    }
    onCommitOnly?.(explicitCandidate)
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
  const hint = !canCommit
    ? getIncompleteHint(firstMissing)
    : amountArmed && needsAmountPick
      ? `Elige el monto: toca ${variantAmounts.map((amount) => formatCOP(amount)).join(' o ')} para registrarlo`
      : undefined
  // Hint and warning truncate to one visual line in the compact card; keep
  // them in the spoken label so they are never lost to screen readers.
  const fullAccessibilityLabel =
    [accessibilityLabel, hint, warning].filter(Boolean).join('. ') || undefined
  const showRegisterOnly = canCommit && registerAndPay && onCommitOnly !== undefined
  const showAmountChips = variantAmounts.length > 1
  const activeAmount = selectedCandidate.draft.amount

  return (
    <ChatMovementCard
      overline={microLabel}
      model={model}
      tone="pending"
      compact
      viewRef={viewRef}
      onPress={onCardPress}
      accessibilityLabel={fullAccessibilityLabel}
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
        showAmountChips || duplicateArmed || showRegisterOnly ? (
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
                      setInternalSelectedAmount(amount)
                      onSelectedAmountChange?.(amount)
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
                onPress={() => onCommit(explicitCandidate)}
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
          </>
        ) : undefined
      }
    />
  )
}
