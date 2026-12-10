import { Text, View } from 'nitro-ui-renderer'
import { Button, Card } from '../../../components/ui'
import type { ChatHandoff } from '../../../domain/chat/types'
import { OPERATING_POCKET_ID } from '../../../domain/pockets'
import type { PocketId } from '../../../domain/types'
import { useTheme } from '../../../theme/tokens'
import type { PocketLike } from './movementCard'

export interface HandoffCardProps {
  handoff: ChatHandoff
  onOpen: () => void
  /**
   * Confirms the transfer directly from the handoff. Only honoured once a
   * destination pocket is known; callers must not pass it otherwise.
   */
  onConfirm?: () => void
  confirmLabel?: string
  /** Active pockets offered as transfer destinations (origin excluded). */
  pockets?: readonly PocketLike[]
  /** Destination chosen in this card; falls back to the parsed prefill. */
  destinationPocketId?: PocketId
  onSelectDestination?: (pocketId: PocketId) => void
}

/**
 * A parsed debt, receivable or transfer intent. Debt and receivable handoffs
 * only open the existing form; a transfer can be confirmed here directly with
 * an undoable receipt, or opened in the form when the user wants to edit it.
 */
export function HandoffCard({
  handoff,
  onOpen,
  onConfirm,
  confirmLabel,
  pockets,
  destinationPocketId,
  onSelectDestination,
}: HandoffCardProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const isTransfer = handoff.intent === 'transfer_pockets'
  const fromId: PocketId =
    isTransfer && handoff.prefill.from !== undefined
      ? handoff.prefill.from
      : OPERATING_POCKET_ID
  const destinations = (pockets ?? []).filter((pocket) => pocket.id !== fromId)
  const effectiveDestination: PocketId | undefined =
    destinationPocketId ??
    (isTransfer ? handoff.prefill.to : undefined)
  const canConfirmTransfer = isTransfer && effectiveDestination !== undefined && onConfirm !== undefined
  const showDestinationChips =
    isTransfer && destinations.length > 0 && onSelectDestination !== undefined
  const subline = canConfirmTransfer
    ? 'Confirma la transferencia o ábrela en el formulario.'
    : isTransfer && effectiveDestination === undefined
      ? 'Elige el bolsillo destino o abre el formulario.'
      : onConfirm
        ? 'Confirma la transferencia o ábrela en el formulario.'
        : 'Se abre el formulario para confirmar.'

  return (
    <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View
          layout={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
        >
          <Text
            color={colors.onPrimaryContainer}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            →
          </Text>
        </View>

        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={2}
          layout={{ flex: 1 }}
        >
          {handoff.label}
        </Text>
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={2}
      >
        {subline}
      </Text>

      {showDestinationChips ? (
        <View layout={{ gap: spacing.xs, marginTop: spacing.xs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Destino
          </Text>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {destinations.map((pocket) => {
              const selected = effectiveDestination === pocket.id
              return (
                <Button
                  key={pocket.id}
                  variant={selected ? 'tonal' : 'subtle'}
                  size="sm"
                  title={pocket.name}
                  accessibilityLabel={`Destino: ${pocket.name}${selected ? ' (seleccionado)' : ''}`}
                  onPress={() => onSelectDestination?.(pocket.id)}
                />
              )
            })}
          </View>
        </View>
      ) : null}

      {canConfirmTransfer || (!isTransfer && onConfirm) ? (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            marginTop: spacing.xs,
          }}
        >
          <Button
            variant="primary"
            size="sm"
            title={confirmLabel ?? 'Transferir ahora'}
            accessibilityLabel={`${confirmLabel ?? 'Transferir ahora'}: ${handoff.label}`}
            onPress={() => onConfirm?.()}
          />
          <Button
            variant="ghost"
            size="sm"
            title="Abrir formulario"
            accessibilityLabel={`Abrir formulario: ${handoff.label}`}
            onPress={onOpen}
          />
        </View>
      ) : (
        <Button
          variant="primary"
          size="sm"
          title="Abrir formulario"
          accessibilityLabel={`Abrir formulario: ${handoff.label}`}
          onPress={onOpen}
          layout={{ alignSelf: 'flex-start', marginTop: spacing.xs }}
        />
      )}
    </Card>
  )
}
