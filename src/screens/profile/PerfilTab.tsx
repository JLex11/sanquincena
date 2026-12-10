import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { AvatarBadge, Button, Card, SettingsRow, TextField } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

export interface PerfilTabProps {
  profileName: string
  statusSummary: string
  onChangeName: (next: string) => void
  nameInputRef?: RefObject<TextInputRef | null>
  recoveryRawJson: string | undefined
  onOpenPrestaciones: () => void
  onOpenSaldoInicial: () => void
  onOpenRespaldo: () => void
}

export function PerfilTab({
  profileName,
  statusSummary,
  onChangeName,
  nameInputRef,
  recoveryRawJson,
  onOpenPrestaciones,
  onOpenSaldoInicial,
  onOpenRespaldo,
}: PerfilTabProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ gap: spacing.lg }}>
      <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.lg }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <AvatarBadge name={profileName} size={44} />
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={1}
            >
              {profileName || 'Tu perfil'}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={1}
            >
              {statusSummary}
            </Text>
          </View>
        </View>
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
        <TextField
          label="Nombre visible"
          value={profileName}
          placeholder="Tu nombre o iniciales"
          accessibilityLabel="Nombre visible opcional"
          syncFromProp={profileName === ''}
          onChangeText={onChangeName}
          inputRef={nameInputRef}
          hint="Solo personaliza tu avatar en este teléfono."
        />
      </Card>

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

      <Card variant="surface" padding={0}>
        <SettingsRow title="Prestaciones sociales" icon="briefcase" onPress={onOpenPrestaciones} />
        <SettingsRow
          title="Saldo inicial"
          subtitle="Ajusta tu saldo real hoy, sin registrarlo como ingreso"
          icon="wallet"
          onPress={onOpenSaldoInicial}
        />
        <SettingsRow title="Respaldo y datos" icon="clipboard" isLast onPress={onOpenRespaldo} />
      </Card>
    </View>
  )
}
