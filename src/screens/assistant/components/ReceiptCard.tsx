import { Text, type ViewRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef } from 'react'
import { Button } from '../../../components/ui'
import type { ChatReceipt } from '../../../state/chatActions'
import { useTheme } from '../../../theme/tokens'
import { ChatMovementCard } from './ChatMovementCard'
import { ChatStatusCard } from './ChatStatusCard'
import { type ChatCardFlight, flightOffset } from './chatLayout'
import type { MovementCardModel } from './movementCard'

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
  onEdit?: () => void
  /** Where the live preview was when this receipt replaced it. */
  enterFrom?: ChatCardFlight
  /** Runs once the entry animation finished, so the hint can be dropped. */
  onEntered?: () => void
}

function receiptTitle(receipt: ChatReceipt): string {
  switch (receipt.undo.kind) {
    case 'register_and_pay':
      return 'Registrado y pagado'
    case 'delete_rule':
      return 'Registrado'
    case 'uncollect_receivable':
      return 'Cobrado'
    case 'undo_debt_installment':
      return 'Cuota pagada'
    case 'unpay_occurrence':
      return 'Pagado'
    case 'reverse_transfer':
      return 'Transferencia'
  }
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
  const readOnly = historical === true
  const canMarkPaid =
    !readOnly && receipt.markPaid !== undefined && !undone && onMarkPaid !== undefined
  const canEdit = !readOnly && receipt.ruleId !== undefined && !undone && onEdit !== undefined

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

  const trailingLabel = undone ? 'Deshecho' : readOnly ? 'Historial' : undefined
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
    undone || readOnly ? undefined : (
      <>
        {canEdit ? (
          <Button
            variant="ghost"
            size="sm"
            title="Editar"
            accessibilityLabel="Editar movimiento"
            onPress={() => onEdit?.()}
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
        <Button
          variant="ghost"
          size="sm"
          title="Deshacer"
          accessibilityLabel="Deshacer registro"
          onPress={onUndo}
        />
      </>
    )

  if (movement) {
    return (
      <ChatMovementCard
        overline={receiptTitle(receipt)}
        model={movement}
        tone={undone ? 'muted' : 'done'}
        viewRef={cardRef}
        trailing={trailing}
        actions={actions}
        dimmed={undone}
      />
    )
  }

  return (
    <ChatStatusCard
      overline={receiptTitle(receipt)}
      label={label}
      tone={undone ? 'muted' : 'done'}
      viewRef={cardRef}
      trailing={trailing}
      actions={actions}
      dimmed={undone}
    />
  )
}
