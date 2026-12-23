import { Text, View } from 'nitro-ui-renderer'
import { Button, SettingsRow } from '../../components/ui'
import { useTheme } from '../../theme/tokens'

export interface CapturaTabProps {
  inboxSupported: boolean
  captureEnabled: boolean
  onCaptureToggle: (next: boolean) => void
  hasNotificationAccess: boolean
  pendingAccessRequest: boolean
  onOpenNotificationAccess: () => void
  promptOnCapture: boolean
  onPromptOnCaptureChange: (next: boolean) => void
  canPrompt: boolean
  promptsBlocked: boolean
  onRequestPromptPermission: () => void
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
        <View>
          <Text
            {...typography.headlineMd}
            color={colors.onSurface}
            layout={{ marginBottom: spacing.sm }}
          >
            Captura bancaria
          </Text>
          <SettingsRow
            tonal
            isLast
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
          <SettingsRow
            tonal
            isLast
            title="Bancos"
            icon="bank"
            value={props.banksValue}
            onPress={props.onOpenBancos}
          />
          <SettingsRow
            tonal
            isLast
            title="Mensajes y SMS"
            icon="chat"
            value={props.messagingValue}
            onPress={props.onOpenMensajes}
          />
          <SettingsRow
            tonal
            title="Pedir confirmación"
            icon="bell"
            subtitle="Aviso con Registrar/Ignorar; oculto mientras el teléfono está bloqueado"
            switchValue={props.promptOnCapture}
            onSwitchChange={props.onPromptOnCaptureChange}
            switchAccessibilityLabel="Pedir confirmación al detectar un movimiento"
            isLast
          />
          {props.captureEnabled && (!props.canPrompt || props.promptsBlocked) ? (
            <View
              layout={{
                paddingHorizontal: spacing.lg,
                paddingBottom: spacing.lg,
                gap: spacing.sm,
              }}
            >
              {!props.canPrompt ? (
                <Button
                  title="Activar avisos"
                  accessibilityLabel="Activar avisos de confirmación"
                  variant="secondary"
                  fullWidth
                  onPress={props.onRequestPromptPermission}
                />
              ) : null}
              {props.canPrompt === false && props.promptsBlocked ? (
                <Text
                  color={colors.onWarningContainer}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  Los avisos están bloqueados en los ajustes del sistema.
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {props.inboxSupported ? <Divider /> : null}
      <View>
        <Text
          {...typography.headlineMd}
          color={colors.onSurface}
          layout={{ marginBottom: spacing.sm }}
        >
          Comprobantes
        </Text>
        <SettingsRow
          tonal
          title="Registrar al escanear"
          icon="camera"
          subtitle="Solo si el comprobante se lee con claridad."
          switchValue={props.autoRegister}
          onSwitchChange={props.onAutoRegisterChange}
          switchAccessibilityLabel="Registrar comprobantes automáticamente cuando la lectura sea clara"
          isLast
        />
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        fontWeight={typography.bodySm.fontWeight}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={3}
      >
        {`Las imágenes se procesan en tu teléfono y se eliminan a los ${props.imageRetentionDays} días.`}
      </Text>
    </View>
  )
}
