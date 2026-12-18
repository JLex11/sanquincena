import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Card, SheetFormLayout, ToggleSwitch } from '../../components/ui'
import { formatSpanishDate } from '../../domain/format'
import type { ReminderKind } from '../../domain/reminders'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useLiveActivitiesEnabled,
  useReminderPlan,
} from '../../state/financialSelectors'
import { useReminderPermission } from '../../state/useReminderPermission'
import { useTheme } from '../../theme/tokens'

const KIND_LABEL: Record<ReminderKind, string> = {
  payday: 'Ingreso',
  payment_due: 'Pago',
  card_cutoff: 'Tarjeta',
  floor_breach: 'Colchón',
  closing: 'Cierre',
}

function kindTone(kind: ReminderKind): 'primary' | 'warning' | 'neutral' | 'error' {
  if (kind === 'floor_breach') return 'warning'
  if (kind === 'payday') return 'primary'
  if (kind === 'card_cutoff') return 'neutral'
  return 'neutral'
}

export function RecordatoriosSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'RecordatoriosSheet'>>()
  const { reminders, enabled, hideAmounts } = useReminderPlan()
  const { setReminderSettings, setLiveActivitiesEnabled } = useFinancialActions()
  const liveEnabled = useLiveActivitiesEnabled()
  const [liveState, setLiveState] = useState({ supported: false, canPost: false })
  const liveReminders = useMemo(() => {
    try {
      return new Reminders()
    } catch {
      return null
    }
  }, [])
  const refreshLiveState = () => {
    if (liveReminders === null) return
    try {
      setLiveState({
        supported: liveReminders.isSupported() && liveReminders.isLiveSupported(),
        canPost: liveReminders.canPostLiveUpdates(),
      })
    } catch {
      setLiveState({ supported: false, canPost: false })
    }
  }
  useEffect(refreshLiveState, [liveReminders])
  const { permission, request, openSettings } = useReminderPermission()
  const { colors, spacing, typography } = useTheme()

  return (
    <SheetFormLayout
      title="Recordatorios"
      subtitle="Avisos de pago, corte de tarjeta y cierre de ciclo."
      onClose={() => navigation.goBack()}
      footer={<Button title="Cerrar" variant="secondary" onPress={() => navigation.goBack()} />}
    >
      <View layout={{ gap: spacing.lg }}>
        <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.md,
            }}
          >
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Activar recordatorios
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                La app prepara los avisos de los próximos días.
              </Text>
            </View>
            <ToggleSwitch
              value={enabled}
              onValueChange={(value) => {
                setReminderSettings({ enabled: value })
                if (value) request()
              }}
              accessibilityLabel="Activar recordatorios"
            />
          </View>

          {enabled && !permission ? (
            <View layout={{ gap: spacing.xs }}>
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Notificaciones del sistema apagadas
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Los avisos se ven aquí; para que suenen con la app cerrada, activa el permiso.
              </Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Activar notificaciones"
                  variant="tonal"
                  size="sm"
                  onPress={request}
                  layout={{ flex: 1 }}
                />
                <Button
                  title="Abrir ajustes"
                  variant="ghost"
                  size="sm"
                  onPress={openSettings}
                  layout={{ flex: 1 }}
                />
              </View>
            </View>
          ) : null}

          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.md,
            }}
          >
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleMd.fontSize}
                lineHeight={typography.titleMd.lineHeight}
                fontWeight={typography.titleMd.fontWeight}
              >
                Ocultar montos
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {enabled
                  ? 'Útil si alguien más puede ver tu pantalla.'
                  : 'Activa los recordatorios para ocultar los montos.'}
              </Text>
            </View>
            <ToggleSwitch
              value={hideAmounts}
              onValueChange={(value) => setReminderSettings({ hideAmounts: value })}
              disabled={!enabled}
              accessibilityLabel="Ocultar montos en recordatorios"
            />
          </View>

          {liveState.supported ? (
            <View layout={{ gap: spacing.xs }}>
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                }}
              >
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    Avisos fijados en pantalla
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Cuenta regresiva del pago de hoy y progreso del cierre, visibles sin abrir la
                    app.
                  </Text>
                </View>
                <ToggleSwitch
                  value={liveEnabled}
                  onValueChange={(value) => {
                    setLiveActivitiesEnabled(value)
                    refreshLiveState()
                  }}
                  accessibilityLabel="Avisos fijados en pantalla"
                />
              </View>
              {liveEnabled && !liveState.canPost ? (
                <View layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    El sistema tiene desactivados los avisos fijados para SanQuincena.
                  </Text>
                  <Button
                    title="Permitir en ajustes"
                    variant="tonal"
                    size="sm"
                    onPress={() => {
                      try {
                        liveReminders?.openLiveUpdateSettings()
                      } catch {
                        // Older native build: nothing to open.
                      }
                    }}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </Card>

        {!enabled ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            Activa los recordatorios para ver aquí los avisos de tus próximos pagos.
          </Text>
        ) : reminders.length === 0 ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            No hay avisos próximos. Registra tus movimientos y tu fecha de pago para que aparezcan.
          </Text>
        ) : (
          <View layout={{ gap: spacing.sm }}>
            {reminders.map((reminder) => (
              <Card
                key={reminder.id}
                variant={reminder.kind === 'floor_breach' ? 'warning' : 'surface'}
                padding={spacing.lg}
                layout={{ gap: spacing.xs }}
              >
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={
                      reminder.kind === 'floor_breach'
                        ? colors.onWarningContainer
                        : colors.onSurface
                    }
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                    layout={{ flex: 1 }}
                  >
                    {reminder.title}
                  </Text>
                  <Badge
                    label={KIND_LABEL[reminder.kind]}
                    tone={kindTone(reminder.kind)}
                    size="sm"
                  />
                </View>
                <Text
                  color={
                    reminder.kind === 'floor_breach'
                      ? colors.onWarningContainer
                      : colors.onSurfaceVariant
                  }
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {reminder.body}
                </Text>
                <Text
                  color={
                    reminder.kind === 'floor_breach'
                      ? colors.onWarningContainer
                      : colors.onSurfaceVariant
                  }
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                >
                  {formatSpanishDate(reminder.dateISO, 'medium')}
                </Text>
              </Card>
            ))}
          </View>
        )}

        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
        >
          Los avisos se programan a las 9:00. Si no das permiso, solo se ven dentro de la app.
        </Text>
      </View>
    </SheetFormLayout>
  )
}
