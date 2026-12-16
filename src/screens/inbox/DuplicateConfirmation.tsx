import { Text } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Button, EnteringView } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'

interface DuplicateConfirmationProps {
  amount: number
  effect: string
  onConfirm: () => void
}

/** Callers key this control by the reviewed movement and destination. */
export function DuplicateConfirmation({ amount, effect, onConfirm }: DuplicateConfirmationProps) {
  const { colors, spacing, typography } = useTheme()
  const [reviewing, setReviewing] = useState(false)
  const pending = useRef(false)

  function finish(confirm: boolean) {
    if (!pending.current) return
    pending.current = false
    if (!confirm) hapticSelection()
    setReviewing(false)
    if (confirm) onConfirm()
  }

  if (!reviewing) {
    return (
      <Button
        title="Registrar de todos modos"
        variant="ghost"
        fullWidth
        onPress={() => {
          hapticNotification('warning')
          pending.current = true
          setReviewing(true)
        }}
      />
    )
  }
  return (
    <EnteringView key="duplicate-review" layout={{ gap: spacing.sm }}>
      <Text {...typography.titleMd} color={colors.onSurface}>
        {`¿Es otro movimiento de ${formatCOP(amount)}?`}
      </Text>
      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
        {`Se creará un registro adicional. ${effect}`}
      </Text>
      <Button title="Cancelar" variant="tonal" fullWidth onPress={() => finish(false)} />
      <Button
        title="Sí, registrar otro"
        variant="secondary"
        fullWidth
        onPress={() => finish(true)}
      />
    </EnteringView>
  )
}
