import { ScrollView, ScrollViewContent, Text, View, type ViewRef } from 'nitro-ui-renderer'
import { type RefObject, useEffect, useState } from 'react'
import { Icon } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import type { ChatCandidate } from '../../../domain/chat/types'
import { formatCOP } from '../../../domain/format'
import { hapticNotification } from '../../../native/haptics'
import { useTheme } from '../../../theme/tokens'
import { missingSlotCopy } from '../chatSessionCopy'
import { ChatMovementCard } from './ChatMovementCard'
import {
  amountScaleVariantAmounts,
  candidateIdentity,
  hasDuplicateWarning,
  safeToSpendWarningForExpense,
} from './chatLayout'
import {
  type MovementCardPocketsInput,
  movementAlternatives,
  movementCardModel,
  movementMetaLabel,
} from './movementCard'

export interface SuggestionCardProps {
  candidate: ChatCandidate
  alternatives?: readonly ChatCandidate[]
  onSelectAlternative?: (candidate: ChatCandidate) => void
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

/**
 * Compact live preview of the movement the current text would register.
 * Only the summary commits. Chips below it refine the draft without
 * registering anything, even when the candidate is executable.
 */
export function SuggestionCard({
  candidate,
  alternatives = [],
  onSelectAlternative,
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
  const { colors, radii, spacing, typography } = useTheme()
  const [duplicateAction, setDuplicateAction] = useState<'primary' | 'registerOnly'>()
  const [amountArmed, setAmountArmed] = useState(false)
  const [internalSelectedAmount, setInternalSelectedAmount] = useState<number | undefined>(
    undefined,
  )
  const selectedAmount = controlledSelectedAmount ?? internalSelectedAmount

  // A candidate change disarms confirmations even when the amount and title match.
  const suggestionKey = candidateIdentity(candidate)
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing candidate identity invalidates a prior confirmation.
  useEffect(() => {
    setDuplicateAction(undefined)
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

  const handleCommit = (action: 'primary' | 'registerOnly') => {
    if (!canCommit) {
      onIncompletePress?.()
      return
    }
    // An ambiguous amount must be picked explicitly before registering;
    // even a second tap only arms the hint, it never commits.
    if (needsAmountPick) {
      setAmountArmed(true)
      hapticNotification('warning')
      return
    }
    // Possible duplicates take a second explicit tap, like BankMessageCard:
    // the first tap only arms «Registrar de todos modos».
    if (duplicate && duplicateAction !== action) {
      setDuplicateAction(action)
      hapticNotification('warning')
      return
    }
    if (action === 'registerOnly') onCommitOnly?.(explicitCandidate)
    else onCommit(explicitCandidate)
  }

  const onCardPress = canCommit ? () => handleCommit('primary') : onIncompletePress
  const registerAndPay =
    selectedCandidate.intent === 'create_movement' &&
    selectedCandidate.registrationMode === 'register_and_pay'
  const income = selectedCandidate.draft.kind === 'income'
  const action = registerAndPay
    ? income
      ? 'Registrar y cobrar'
      : 'Registrar y pagar'
    : 'Registrar'
  const accessibilityLabel = canCommit
    ? `${action} ${selectedCandidate.label}` +
      (duplicateAction === 'primary' ? '. Toca de nuevo para registrar de todos modos' : '')
    : onIncompletePress
      ? 'Completar registro'
      : undefined

  const isPaid = selectedCandidate.intent === 'mark_paid'
  const model = movementCardModel(selectedCandidate, todayISO, pockets)
  const kind = income ? 'Ingreso' : 'Gasto'
  const microLabel = isPaid ? 'Marcar como pagado' : registerAndPay ? `${kind} · ${action}` : kind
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
    ? firstMissing
      ? missingSlotCopy(firstMissing).title
      : 'Completa los datos'
    : amountArmed && needsAmountPick
      ? 'Elige el monto correcto'
      : undefined
  // Hint and warning truncate to one visual line in the compact card; keep
  // them in the spoken label so they are never lost to screen readers.
  const fullAccessibilityLabel =
    [accessibilityLabel, movementMetaLabel(model.metaParts), hint, warning]
      .filter(Boolean)
      .join('. ') || undefined
  const showRegisterOnly = canCommit && registerAndPay && onCommitOnly !== undefined
  const showAmountChips = variantAmounts.length > 1
  const activeAmount = selectedCandidate.draft.amount
  const executable = canCommit && !needsAmountPick && (!duplicate || duplicateAction === 'primary')
  const choices = movementAlternatives(selectedCandidate, alternatives)
  const showChoices = onSelectAlternative !== undefined && choices.length > 0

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
            width: 36,
            height: 36,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{
            background: executable ? colors.primary : colors.surfaceContainer,
            cornerRadius: radii.full,
          }}
        >
          {executable ? (
            <Icon
              name="check"
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.onPrimary }}
            />
          ) : (
            <Text color={colors.onSurfaceVariant} {...typography.headlineMd}>
              !
            </Text>
          )}
        </View>
      }
      actions={
        showChoices || showAmountChips || duplicateAction || showRegisterOnly ? (
          <>
            {showChoices ? (
              <View layout={{ width: '100%', gap: spacing.xs }}>
                <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                  ¿Quisiste decir…?
                </Text>
                <ScrollView
                  showsHorizontalScrollIndicator={false}
                  layout={{ height: 44, flex: 0, flexDirection: 'row' }}
                >
                  <ScrollViewContent
                    layout={{ flexDirection: 'row', flexShrink: 0, gap: spacing.sm }}
                  >
                    {choices.map(({ label, candidate: option }) => (
                      <Button
                        key={option.id}
                        variant="tonal"
                        size="sm"
                        title={label}
                        accessibilityLabel={`Cambiar vista previa a ${option.label}`}
                        onPress={() => onSelectAlternative(option)}
                      />
                    ))}
                  </ScrollViewContent>
                </ScrollView>
              </View>
            ) : null}
            {showAmountChips
              ? variantAmounts.map((amount) => (
                  <Button
                    key={amount}
                    variant={
                      selectedAmount !== undefined && amount === activeAmount ? 'tonal' : 'subtle'
                    }
                    size="sm"
                    title={formatCOP(amount)}
                    accessibilityLabel={`Usar monto ${formatCOP(amount)}`}
                    onPress={() => {
                      setInternalSelectedAmount(amount)
                      onSelectedAmountChange?.(amount)
                      setDuplicateAction(undefined)
                    }}
                  />
                ))
              : null}
            {duplicateAction ? (
              <Button
                variant="secondary"
                size="sm"
                title="Registrar de todos modos"
                accessibilityLabel={
                  duplicateAction === 'registerOnly'
                    ? 'Solo registrar de todos modos. Posible duplicado.'
                    : 'Registrar de todos modos, es un posible duplicado'
                }
                onPress={() => handleCommit(duplicateAction)}
              />
            ) : null}
            {showRegisterOnly ? (
              <Button
                variant="ghost"
                size="sm"
                title="Solo registrar"
                accessibilityLabel={`Solo registrar ${selectedCandidate.label} ${income ? 'sin cobrar' : 'sin pagar'}`}
                onPress={() => handleCommit('registerOnly')}
              />
            ) : null}
          </>
        ) : undefined
      }
    />
  )
}
