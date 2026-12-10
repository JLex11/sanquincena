import { Text, View } from 'nitro-ui-renderer'
import { Button, Card, SettingsRow } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

export interface CapturaTabProps {
  inboxSupported: boolean
  captureEnabled: boolean
  onCaptureToggle: (next: boolean) => void
  hasNotificationAccess: boolean
  pendingAccessRequest: boolean
  onOpenNotificationAccess: () => void
  banksValue: string
  onOpenBancos: () => void
  messagingValue: string
  onOpenMensajes: () => void
  autoRegister: boolean
  onAutoRegisterChange: (next: boolean) => void
  imageRetentionDays: number
}

function Divider() {
  const { colors, spacing } = useTheme()
  return (
    <View
      layout={{ height: 1, marginHorizontal: spacing.lg }}
      style={{ background: colors.outlineVariant }}
    />
  )
}

export function CapturaTab(props: CapturaTabProps) {
  const { colors, spacing, typography } = useTheme()
  const showAccessButton =
    props.inboxSupported && (!props.hasNotificationAccess || props.captureEnabled)

  return (
    <View layout={{ gap: spacing.lg }}>
      {props.inboxSupported ? (
        <Card variant="surface" padding={0}>
          <SettingsRow
            title="Capturar notificaciones"
            icon="bell"
            subtitle={
              props.pendingAccessRequest
                ? 'Concede el permiso y vuelve a la app'
                : props.captureEnabled
                  ? 'Llega a tu bandeja para confirmar o ignorar'
                  : undefined
            }
            switchValue={props.captureEnabled}
            onSwitchChange={props.onCaptureToggle}
            switchAccessibilityLabel="Capturar notificaciones bancarias"
          />
          {showAccessButton ? (
            <View layout={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
              <Button
                title={props.hasNotificationAccess ? 'Abrir ajustes' : 'Conceder acceso'}
                accessibilityLabel={
                  props.hasNotificationAccess
                    ? 'Abrir ajustes de acceso a notificaciones del sistema'
                    : 'Dar acceso a notificaciones'
                }
                variant="secondary"
                fullWidth
                onPress={props.onOpenNotificationAccess}
              />
            </View>
          ) : null}
          <Divider />
          <SettingsRow
            title="Bancos"
            icon="bank"
            value={props.banksValue}
            onPress={props.onOpenBancos}
          />
          <Divider />
          <SettingsRow
            title="Mensajes y SMS"
            icon="chat"
            value={props.messagingValue}
            isLast
            onPress={props.onOpenMensajes}
          />
        </Card>
      ) : null}

      <Card variant="surface" padding={0}>
        <SettingsRow
          title="Registrar automáticamente"
          icon="camera"
          subtitle="Solo si la lectura es clara."
          switchValue={props.autoRegister}
          onSwitchChange={props.onAutoRegisterChange}
          switchAccessibilityLabel="Registrar comprobantes automáticamente cuando la lectura sea clara"
          isLast
        />
      </Card>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        fontWeight={typography.bodySm.fontWeight}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={3}
      >
        {`Todo se procesa en este teléfono. El OCR guarda las imágenes ${props.imageRetentionDays} días y luego se eliminan.`}
      </Text>
    </View>
  )
}
