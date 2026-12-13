import { Text, View } from 'nitro-ui-renderer'
import { Button, Card, SettingsRow } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

export interface PerfilTabProps {
  recoveryRawJson: string | undefined
  onOpenSaldoInicial: () => void
  onOpenRespaldo: () => void
}

export function PerfilTab({ recoveryRawJson, onOpenSaldoInicial, onOpenRespaldo }: PerfilTabProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ gap: spacing.lg }}>
      <Text {...typography.headlineMd} color={colors.onSurface}>
        Tus datos
      </Text>

      {recoveryRawJson !== undefined ? (
        <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodyMd.fontSize}
            fontWeight={typography.bodyMd.fontWeight}
            lineHeight={typography.bodyMd.lineHeight}
          >
            Se conservó una copia que la app no pudo leer. Guárdala antes de reiniciar o restaurar.
          </Text>
          <Button
            title="Recuperar copia original"
            variant="secondary"
            fullWidth
            onPress={onOpenRespaldo}
          />
        </Card>
      ) : null}

      <View>
        <SettingsRow
          tonal
          title="Saldo inicial"
          subtitle="Ajusta tu saldo real hoy, sin registrarlo como ingreso"
          icon="wallet"
          onPress={onOpenSaldoInicial}
        />
        <SettingsRow
          tonal
          title="Respaldo y datos"
          icon="clipboard"
          isLast
          onPress={onOpenRespaldo}
        />
      </View>
    </View>
  )
}
