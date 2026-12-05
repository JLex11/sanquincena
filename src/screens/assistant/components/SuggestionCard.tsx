import { Image, View, type ViewRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { icons } from '../../../assets/icons'
import { Button } from '../../../components/ui'
import type { ChatCandidate, ChatSlot } from '../../../domain/chat/types'
import { useTheme } from '../../../theme/tokens'
import { ChatMovementCard } from './ChatMovementCard'
import { movementCardModel } from './movementCard'

export interface SuggestionCardProps {
  candidate: ChatCandidate
  todayISO: string
  onCommit: () => void
  /** Optional secondary action for past-tense drafts: register without paying. */
  onCommitOnly?: () => void
  /** Opens the form prefilled with a detected recurring pattern. */
  onUseRecurrence?: () => void
  onEdit?: () => void
  canCommit?: boolean
  onIncompletePress?: () => void
  onOpenForm?: () => void
  viewRef?: RefObject<ViewRef | null>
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
}: SuggestionCardProps) {
  const { colors, radii } = useTheme()
  const onCardPress = canCommit ? onCommit : onIncompletePress
  const registerAndPay =
    candidate.intent === 'create_movement' && candidate.registrationMode === 'register_and_pay'
  const accessibilityLabel = canCommit
    ? `${registerAndPay ? 'Registrar y pagar' : 'Registrar'} ${candidate.label}`
    : onIncompletePress
      ? 'Completar registro'
      : undefined

  const isPaid = candidate.intent === 'mark_paid'
  const draft = candidate.draft
  const model = movementCardModel(candidate, todayISO)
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
      : model.kindAssumed
        ? 'asumido'
        : 'sugerido'
  const microLabel = registerAndPay ? baseMicroLabel : `${baseMicroLabel} ${microSuffix}`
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
  const showFormAction = !canCommit && onOpenForm !== undefined
  const showRegisterOnly = canCommit && registerAndPay && onCommitOnly !== undefined
  const showRecurrenceAction = onUseRecurrence !== undefined
  const showEditAction = onEdit !== undefined

  return (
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
          <Image
            image={icons.check}
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: canCommit ? colors.onPrimary : colors.onSurfaceVariant }}
          />
        </View>
      }
      actions={
        showFormAction || showRegisterOnly || showRecurrenceAction || showEditAction ? (
          <>
            {showRegisterOnly ? (
              <Button
                variant="ghost"
                size="sm"
                title="Solo registrar"
                accessibilityLabel={`Solo registrar ${candidate.label} sin pagar`}
                onPress={onCommitOnly}
              />
            ) : null}
            {showRecurrenceAction ? (
              <Button
                variant="ghost"
                size="sm"
                title="Crear recurrente"
                accessibilityLabel={`Crear movimiento recurrente ${
                  candidate.draft.title?.trim() || candidate.label
                }`}
                onPress={onUseRecurrence}
              />
            ) : null}
            {showFormAction ? (
              <Button variant="ghost" size="sm" title="Abrir formulario" onPress={onOpenForm} />
            ) : null}
            {showEditAction ? (
              <Button variant="ghost" size="sm" title="Editar" onPress={onEdit} />
            ) : null}
          </>
        ) : undefined
      }
    />
  )
}
