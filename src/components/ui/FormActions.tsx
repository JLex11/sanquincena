import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useState } from 'react'
import { hapticNotification } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { Button } from './Button'

export function FormChapter({ title }: { title: string }) {
  const { colors, typography } = useTheme()
  return (
    <Text {...typography.headlineMd} color={colors.onSurface}>
      {title}
    </Text>
  )
}

function Confirmation({
  title,
  cancelLabel,
  confirmLabel,
  cancel,
  confirm,
  disabled,
}: {
  title: string
  cancelLabel: string
  confirmLabel: string
  cancel: () => void
  confirm: () => void
  disabled?: boolean
}) {
  const { spacing, colors, typography } = useTheme()
  return (
    <View layout={{ gap: spacing.sm }}>
      <Text {...typography.titleMd} color={colors.error}>
        {title}
      </Text>
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title={cancelLabel}
          onPress={cancel}
          disabled={disabled}
          variant="secondary"
          layout={{ flex: 1 }}
        />
        <Button
          title={confirmLabel}
          onPress={confirm}
          disabled={disabled}
          variant="destructive"
          layout={{ flex: 1 }}
        />
      </View>
    </View>
  )
}

export function useDiscardGuard(dirty: boolean, onClose: () => void, busy = false) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!dirty) setAsking(false)
  }, [dirty])
  const close = useCallback(() => {
    if (busy) return
    if (dirty) {
      // Arming the discard prompt; closing it again (asking) stays silent.
      if (!asking) hapticNotification('warning')
      setAsking((value) => !value)
    } else onClose()
  }, [dirty, onClose, busy, asking])
  const prompt =
    asking && dirty ? (
      <Confirmation
        title="¿Descartar cambios?"
        cancelLabel="Seguir editando"
        confirmLabel="Descartar"
        cancel={() => setAsking(false)}
        confirm={() => {
          setAsking(false)
          onClose()
        }}
        disabled={busy}
      />
    ) : null
  return { close, prompt }
}

export function DangerAction({
  title,
  onConfirm,
  disabled,
}: {
  title: string
  onConfirm: () => void
  disabled?: boolean
}) {
  const [asking, setAsking] = useState(false)
  return asking ? (
    <Confirmation
      title={`¿${title}?`}
      cancelLabel="Cancelar"
      confirmLabel="Confirmar"
      disabled={disabled}
      cancel={() => setAsking(false)}
      confirm={() => {
        setAsking(false)
        onConfirm()
      }}
    />
  ) : (
    <Button
      fullWidth
      title={title}
      variant="destructiveGhost"
      disabled={disabled}
      onPress={() => {
        hapticNotification('warning')
        setAsking(true)
      }}
    />
  )
}
