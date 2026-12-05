import { Text, View } from 'nitro-ui-renderer'
import { Button, Card } from '../../../components/ui'
import type { ChatHandoff } from '../../../domain/chat/types'
import { useTheme } from '../../../theme/tokens'

export interface HandoffCardProps {
  handoff: ChatHandoff
  onOpen: () => void
  /** Confirms the transfer directly from the handoff instead of opening the form. */
  onConfirm?: () => void
  confirmLabel?: string
}

/**
 * A parsed debt, receivable or transfer intent. Debt and receivable handoffs
 * only open the existing form; a transfer can be confirmed here directly with
 * an undoable receipt, or opened in the form when the user wants to edit it.
 */
export function HandoffCard({ handoff, onOpen, onConfirm, confirmLabel }: HandoffCardProps) {
  const { colors, radii, spacing, typography } = useTheme()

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
        {onConfirm
          ? 'Confirma la transferencia o ábrela en el formulario.'
          : 'Se abre el formulario para confirmar.'}
      </Text>

      {onConfirm ? (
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
            onPress={onConfirm}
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
