import { Text, View } from 'nitro-ui-renderer'
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SettingsRow,
} from '../../components/ui'
import type { ProfileId } from '../../domain/profiles'
import { useTheme } from '../../theme/tokens'

const PROFILE_SWITCH_OPTIONS: ReadonlyArray<SegmentedOption<ProfileId>> = [
  { value: 'personal', label: 'Personal' },
  { value: 'business', label: 'Negocio' },
]

export interface PerfilTabProps {
  activeProfile: ProfileId
  hasBothProfiles: boolean
  onSwitchProfile: (id: ProfileId) => void
  onEnableAndSwitchProfile: (id: ProfileId) => void
  recoveryRawJson: string | undefined
  onOpenSaldoInicial: () => void
  onOpenRespaldo: () => void
}

export function PerfilTab({
  activeProfile,
  hasBothProfiles,
  onSwitchProfile,
  onEnableAndSwitchProfile,
  recoveryRawJson,
  onOpenSaldoInicial,
  onOpenRespaldo,
}: PerfilTabProps) {
  const { colors, spacing, typography } = useTheme()
  const isBusiness = activeProfile === 'business'

  return (
    <View layout={{ gap: spacing.lg }}>
      <View layout={{ gap: spacing.sm }}>
        <Text {...typography.headlineMd} color={colors.onSurface}>
          Perfiles
        </Text>
        {hasBothProfiles ? (
          <View layout={{ gap: spacing.xs }}>
            <SegmentedControl<ProfileId>
              variant="tonal"
              options={PROFILE_SWITCH_OPTIONS}
              value={activeProfile}
              onChange={onSwitchProfile}
              fullWidth
            />
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Cada perfil mantiene saldos, bolsillos e historial por separado.
            </Text>
          </View>
        ) : (
          <SettingsRow
            tonal
            isLast
            title={isBusiness ? 'Crear perfil personal' : 'Administrar un negocio'}
            subtitle={
              isBusiness
                ? 'Lleva tus finanzas personales sin mezclarlas'
                : 'Crea un perfil aparte para ingresos, gastos y nómina'
            }
            icon={isBusiness ? 'user' : 'briefcase'}
            onPress={() => onEnableAndSwitchProfile(isBusiness ? 'personal' : 'business')}
          />
        )}
      </View>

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
          title="Saldo actual"
          subtitle="Ajústalo sin registrar un ingreso"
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
