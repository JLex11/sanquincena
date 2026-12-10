import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Button, Card, SettingsRow, SheetFormLayout } from '../../components/ui'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useInbox } from '../../state/InboxStore'
import { useMessageInboxPermissions } from '../../state/useMessageInboxPermissions'
import { useTheme } from '../../theme/tokens'
import {
  BANK_APPS,
  isGoogleWalletEnabled,
  toggleAllowedPackage,
  toggleGoogleWallet,
} from './captureSources'

export function BancosSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'BancosSheet'>>()
  const { settings, setAllowedPackages } = useInbox()
  const { supported, hasNotificationAccess, pendingAccessRequest, openNotificationAccessSettings } =
    useMessageInboxPermissions()
  const { colors, spacing, typography } = useTheme()

  return (
    <SheetFormLayout
      title="Bancos"
      subtitle="Elige qué apps leer."
      onClose={() => navigation.goBack()}
      footer={<Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />}
    >
      {!supported ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          No disponible en este dispositivo.
        </Text>
      ) : (
        <View layout={{ gap: spacing.lg }}>
          {!hasNotificationAccess ? (
            <View layout={{ gap: spacing.sm }}>
              <Button
                title="Conceder acceso"
                accessibilityLabel="Dar acceso a notificaciones"
                variant="secondary"
                fullWidth
                onPress={openNotificationAccessSettings}
              />
              {pendingAccessRequest ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  Concede el permiso y vuelve a la app.
                </Text>
              ) : null}
            </View>
          ) : null}
          <Card variant="surface" padding={0}>
            {BANK_APPS.map((bank, index) => (
              <SettingsRow
                key={bank.packageName}
                title={bank.label}
                switchValue={settings.allowedPackages.includes(bank.packageName)}
                onSwitchChange={(enabled) =>
                  setAllowedPackages(
                    toggleAllowedPackage(settings.allowedPackages, bank.packageName, enabled),
                  )
                }
                switchAccessibilityLabel={`Detectar notificaciones de ${bank.label}`}
                isLast={index === BANK_APPS.length - 1}
              />
            ))}
          </Card>
          <View layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Billetera del teléfono
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              numberOfLines={2}
            >
              Avisos de pagos tap to pay. Si tu banco también avisa la misma compra, se unifica en
              la bandeja.
            </Text>
          </View>
          <Card variant="surface" padding={0}>
            <SettingsRow
              title="Google Wallet"
              switchValue={isGoogleWalletEnabled(settings.allowedPackages)}
              onSwitchChange={(enabled) =>
                setAllowedPackages(toggleGoogleWallet(settings.allowedPackages, enabled))
              }
              switchAccessibilityLabel="Detectar pagos de Google Wallet"
              isLast
            />
          </Card>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            Solo se leen las apps elegidas. Nada sale del teléfono.
          </Text>
        </View>
      )}
    </SheetFormLayout>
  )
}
