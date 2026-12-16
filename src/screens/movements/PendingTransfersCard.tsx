import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button } from '../../components/ui'
import { IconTile } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { PocketId, PocketTransfer } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'

export interface PendingTransfersCardProps {
  transfers: readonly PocketTransfer[]
  onConfirm: (transferId: string) => { ok: boolean; error?: string }
  pocketNameFor: (id: PocketId) => string
}

/** Only scheduled transfers stay in Movimientos; completed ones live in Línea temporal. */
export function PendingTransfersCard({
  transfers,
  onConfirm,
  pocketNameFor,
}: PendingTransfersCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null)
  const [error, setError] = useState('')

  if (transfers.length === 0) return null

  return (
    <View layout={{ gap: spacing.md }}>
      <Text color={colors.onSurface} {...typography.headlineMd}>
        {`Transferencias programadas (${transfers.length})`}
      </Text>

      {transfers.map((transfer, index) => {
        const confirming = confirmTransferId === transfer.id
        const direction = `${pocketNameFor(transfer.from)} → ${pocketNameFor(transfer.to)}`
        return (
          <View key={transfer.id} layout={{ gap: spacing.xs }}>
            {index > 0 ? (
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            ) : null}

            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: spacing.sm,
              }}
            >
              <IconTile icon="transfer" />
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  {direction}
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                  numberOfLines={1}
                >
                  {transfer.note
                    ? `${formatSpanishDate(transfer.dateISO, 'medium')} · ${transfer.note}`
                    : formatSpanishDate(transfer.dateISO, 'medium')}
                </Text>
              </View>
              <Text
                color={colors.onSurface}
                font={fonts.tabularBold}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                numberOfLines={1}
              >
                {formatCOP(transfer.amount)}
              </Text>
            </View>

            <Button
              title={confirming ? 'Confirmar transferencia ahora' : 'Registrar transferencia'}
              variant={confirming ? 'primary' : 'ghost'}
              size="sm"
              fullWidth
              accessibilityLabel={`Registrar transferencia de ${formatCOP(transfer.amount)}`}
              onPress={() => {
                setError('')
                if (!confirming) {
                  setConfirmTransferId(transfer.id)
                  return
                }
                const result = onConfirm(transfer.id)
                setConfirmTransferId(null)
                if (!result.ok) {
                  hapticNotification('error')
                  setError(result.error ?? 'No se pudo registrar la transferencia.')
                } else {
                  hapticNotification('success')
                }
              }}
            />

            {confirming ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Se moverá el dinero entre los bolsillos con fecha de hoy.
              </Text>
            ) : null}
          </View>
        )
      })}

      {error ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {error}
        </Text>
      ) : null}
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
    </View>
  )
}
