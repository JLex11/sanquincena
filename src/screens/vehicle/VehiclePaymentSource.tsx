import { Text } from 'nitro-ui-renderer'
import { ToggleSwitch } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import type { VehiclePaymentChoice } from '../../domain/vehicleGoalActions'
import { useTheme } from '../../theme/tokens'

export function VehiclePaymentSource({
  source,
  operating,
  onChange,
}: {
  source: VehiclePaymentChoice & { locked: boolean }
  operating: boolean
  onChange: (value: boolean) => void
}) {
  const { colors, typography } = useTheme()
  return (
    <>
      {source.locked ? (
        <Text color={colors.onSurfaceVariant} fontSize={typography.bodySm.fontSize}>
          Se conserva el bolsillo del primer abono.
        </Text>
      ) : (
        <ToggleSwitch
          value={operating}
          onValueChange={onChange}
          label="Pagar desde la cuenta operativa"
          accessibilityLabel="Pagar desde la cuenta operativa en lugar de la meta"
        />
      )}
      {source.topUp > 0 ? (
        <Text color={colors.onSurface} fontSize={typography.bodyMd.fontSize}>
          {'Al confirmar, se transferirán ' +
            formatCOP(source.topUp) +
            ' desde la cuenta operativa para completar la meta antes del pago.'}
        </Text>
      ) : null}
    </>
  )
}
