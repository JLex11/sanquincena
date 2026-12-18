import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Button, Card, SettingsRow, SheetFormLayout } from '../../components/ui'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useInbox } from '../../state/InboxStore'
import { useMessageInboxPermissions } from '../../state/useMessageInboxPermissions'
import { useTheme } from '../../theme/tokens'
import { toggleAllowedPackage } from './captureSources'

export function MensajesSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'MensajesSheet'>>()
  const { settings, setAllowedPackages } = useInbox()
  const {
    supported,
    messagingApps,
    hasNotificationAccess,
    pendingAccessRequest,
    hasSmsPermission,
    pendingSmsPermission,
    openNotificationAccessSettings,
    requestSmsPermission,
    handleSmsCaptureToggle,
  } = useMessageInboxPermissions()
  const { colors, spacing, typography } = useTheme()

  const smsSubtitle = hasSmsPermission
    ? 'Permiso activo'
    : pendingSmsPermission
      ? 'Concede el permiso y vuelve a la app'
      : 'SMS de tu banco, directo en el teléfono'

  return (
    <SheetFormLayout
      title="Mensajes y SMS"
      subtitle="Otras vías para detectar movimientos."
      onClose={() => navigation.goBack()}
      footer={<Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />}
    >
      <View layout={{ gap: spacing.lg }}>
        {!supported ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            No disponible en este dispositivo.
          </Text>
        ) : (
          <>
            <Card variant="surface" padding={0}>
              <SettingsRow
                title="SMS del sistema"
                icon="chat"
                subtitle={smsSubtitle}
                switchValue={settings.smsCaptureEnabled}
                onSwitchChange={handleSmsCaptureToggle}
                switchAccessibilityLabel="Capturar SMS del sistema"
                isLast
              />
            </Card>

            {!hasSmsPermission ? (
              <View layout={{ paddingHorizontal: spacing.lg }}>
                <Button
                  title="Dar acceso a SMS"
                  variant="secondary"
                  fullWidth
                  onPress={requestSmsPermission}
                />
              </View>
            ) : null}

            <View layout={{ gap: spacing.xs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Apps de mensajes
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                numberOfLines={2}
              >
                Alternativa sin permiso de SMS. En Android 15 el sistema puede ocultar el contenido.
              </Text>
            </View>

            {messagingApps.length === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                No encontramos una app de mensajes instalada.
              </Text>
            ) : (
              <>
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
                  {messagingApps.map((app, index) => (
                    <SettingsRow
                      key={app.packageName}
                      title={app.label}
                      switchValue={settings.allowedPackages.includes(app.packageName)}
                      onSwitchChange={(enabled) =>
                        setAllowedPackages(
                          toggleAllowedPackage(settings.allowedPackages, app.packageName, enabled),
                        )
                      }
                      switchAccessibilityLabel={`Detectar mensajes de ${app.label}`}
                      isLast={index === messagingApps.length - 1}
                    />
                  ))}
                </Card>
              </>
            )}

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              Solo se leen las apps y los SMS elegidos; nada se envía a un servidor, los duplicados
              se unifican y los SMS funcionan también en Android 15.
            </Text>
          </>
        )}
      </View>
    </SheetFormLayout>
  )
}
