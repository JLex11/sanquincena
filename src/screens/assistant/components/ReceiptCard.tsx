import { Text, type ViewRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef } from 'react'
import { Button } from '../../../components/ui'
import { isMovementReceiptCurrent } from '../../../domain/chat/receiptVersion'
import type { ChatReceipt } from '../../../state/chatActions'
import { useFinancialState } from '../../../state/financialSelectors'
import { useTheme } from '../../../theme/tokens'
import { ChatMovementCard } from './ChatMovementCard'
import { ChatStatusCard } from './ChatStatusCard'
import { type ChatCardFlight, flightOffset } from './chatLayout'
import { type MovementCardModel, receiptTarget, receiptTitle } from './movementCard'

export interface ReceiptCardProps {
  receipt: ChatReceipt
  label: string
  /** Movement kept from the preview, so the receipt renders the same card. */
  movement?: MovementCardModel
  undone: boolean
  /** Loaded from the archive: shown as a record without undo/edit actions. */
  historical?: boolean
  onUndo: () => void
  onMarkPaid?: () => void
  onEdit?: (ruleId: string, occurrenceKey?: string) => void
  /** Where the live preview was when this receipt replaced it. */
  enterFrom?: ChatCardFlight
  /** Runs once the entry animation finished, so the hint can be dropped. */
  onEntered?: () => void
}

export function ReceiptCard({
  receipt,
  label,
  movement,
  undone,
  historical = false,
  onUndo,
  onMarkPaid,
  onEdit,
  enterFrom,
  onEntered,
}: ReceiptCardProps) {
  const { colors, motion, typography } = useTheme()
  const cardRef = useRef<ViewRef | null>(null)
  const startedRef = useRef(false)
  const state = useFinancialState()
  const stale = !historical && !undone && !isMovementReceiptCurrent(state, receipt)
  const readOnly = historical || stale
  const target = historical || undone ? undefined : receiptTarget(receipt, state, stale)
  const canMarkPaid =
    !readOnly && receipt.markPaid !== undefined && !undone && onMarkPaid !== undefined

  // The receipt mounts where the List anchored it, which for a short
  // conversation is above the composer. Start it where the preview card was and
  // travel up, so committing keeps the same card on screen.
  useLayoutEffect(() => {
    if (!enterFrom || startedRef.current) return
    const view = cardRef.current
    if (!view) return
    startedRef.current = true
    view.opacity = 0
    let frames = 0
    let frameId = 0
    const start = () => {
      const frame = view.getFrameInWindow()
      const offset = flightOffset(enterFrom, frame)
      if (!offset) {
        if (frames++ < 4) {
          frameId = requestAnimationFrame(start)
          return
        }
        view.opacity = 1
        onEntered?.()
        return
      }
      view.setTranslation(offset.x, offset.y, 0)
      view.opacity = 1
      view
        .animate(motion.sharedElement, motion.sharedElementCurve, () => {
          view.setTranslation(0, 0, 0)
          onEntered?.()
        })
        .startAnimation()
    }
    frameId = requestAnimationFrame(start)
    return () => {
      cancelAnimationFrame(frameId)
      view.opacity = 1
    }
  }, [enterFrom, motion.sharedElement, motion.sharedElementCurve, onEntered])

  const overline = undone
    ? 'Deshecho'
    : stale
      ? 'Registro anterior'
      : receiptTitle(receipt, movement)
  const trailingLabel = historical ? 'Historial' : undefined
  const undoneDetail = undone ? (receipt.undoneDetail ?? 'Se revirtió el registro.') : undefined
  const trailing =
    trailingLabel !== undefined ? (
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 0 }}
      >
        {trailingLabel}
      </Text>
    ) : undefined

  const actions =
    undone || historical || (stale && !target) ? undefined : (
      <>
        {target && onEdit ? (
          <Button
            variant="ghost"
            size="sm"
            title={stale ? 'Ver registro actual' : target.occurrenceKey ? 'Ver detalle' : 'Editar'}
            accessibilityLabel={
              stale
                ? 'Ver registro actual'
                : target.occurrenceKey
                  ? 'Ver detalle del movimiento'
                  : 'Editar movimiento'
            }
            onPress={() => onEdit(target.ruleId, target.occurrenceKey)}
          />
        ) : null}
        {canMarkPaid ? (
          <Button
            variant="subtle"
            size="sm"
            title="Marcar pagado"
            accessibilityLabel="Marcar registro como pagado"
            onPress={onMarkPaid}
          />
        ) : null}
        {!readOnly ? (
          <Button
            variant="ghost"
            size="sm"
            title="Deshacer"
            accessibilityLabel="Deshacer registro"
            onPress={onUndo}
          />
        ) : null}
      </>
    )

  if (movement && !receipt.operation) {
    return (
      <ChatMovementCard
        overline={overline}
        model={movement}
        tone={undone || stale ? 'muted' : 'done'}
        viewRef={cardRef}
        trailing={trailing}
        actions={actions}
        dimmed={undone || stale}
        hint={undoneDetail}
      />
    )
  }

  return (
    <ChatStatusCard
      overline={overline}
      label={label}
      operation={receipt.operation}
      undoneDetail={undoneDetail}
      viewRef={cardRef}
      trailing={trailing}
      actions={actions}
    />
  )
}
