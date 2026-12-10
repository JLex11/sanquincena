import { MessageInbox, type MessagingApp } from 'app-messageinbox'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Platform } from 'nitro-ui-core'
import { useNavigation } from 'nitro-ui-navigation'
import {
  AnimationCurve,
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AvatarBadge,
  Badge,
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { describePaymentDays, paymentDaysFromInput } from '../../domain/frequency'
import type { ExperienceMode, ThemeMode } from '../../domain/types'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
  useProfileName,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useReminderPermission } from '../../state/useReminderPermission'
import { useTheme } from '../../theme/tokens'

export interface PerfilConfigScreenProps {
  navigation?: StackNavigationProp<RootStackParamList, 'PerfilConfig'>
}

const THEME_OPTIONS: ReadonlyArray<SegmentedOption<ThemeMode>> = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'auto', label: 'Sistema' },
]

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<'90' | '365'>> = [
  { value: '90', label: '90 días' },
  { value: '365', label: '12 meses' },
]

const EXPERIENCE_OPTIONS: ReadonlyArray<SegmentedOption<ExperienceMode>> = [
  { value: 'simple', label: 'Simple' },
  { value: 'advanced', label: 'Avanzado' },
]

type PaydayChoice = '15/30' | '30' | '15' | 'custom'

const PAYDAY_OPTIONS: ReadonlyArray<SegmentedOption<PaydayChoice>> = [
  { value: '15/30', label: '15 y 30' },
  { value: '30', label: 'Día 30' },
  { value: '15', label: 'Día 15' },
  { value: 'custom', label: 'Otros' },
]

const BANK_APPS = [
  { packageName: 'com.bancolombia.app', label: 'Bancolombia' },
  { packageName: 'com.nequi.MobileApp', label: 'Nequi' },
  { packageName: 'com.nu.production', label: 'Nu' },
  { packageName: 'com.davivienda.daviplataapp', label: 'Daviplata' },
  { packageName: 'com.davivienda.daviviendaapp', label: 'Davivienda' },
  { packageName: 'com.bancodebogota.bancamovil', label: 'Banco de Bogotá' },
  { packageName: 'co.com.bbva.mb', label: 'BBVA' },
  { packageName: 'eu.netinfo.colpatria.system', label: 'Scotiabank Colpatria' },
  { packageName: 'co.com.bancofalabella.mobile.omc', label: 'Falabella' },
  { packageName: 'com.sistecredito.credinet.personas', label: 'Sistecrédito' },
] as const

interface SettingsActionRowProps {
  title: string
  subtitle: string
  destructive?: boolean
  isLast?: boolean
  onPress: () => void
}

function SettingsActionRow({
  title,
  subtitle,
  destructive = false,
  isLast = false,
  onPress,
}: SettingsActionRowProps) {
  const { colors, motion, spacing, typography } = useTheme()
  const rowRef = useRef<ViewRef | null>(null)
  const onPressRef = useRef(onPress)
  onPressRef.current = onPress

  useAccessibility(rowRef, `${title}. ${subtitle}`, 'button', true, false, () =>
    onPressRef.current(),
  )

  const [tapGesture] = useState(() => new TapGestureRecognizer())
  const gestureRecognizers = useMemo(() => [tapGesture], [tapGesture])

  useEffect(() => {
    tapGesture.onTap = () => {
      const view = rowRef.current
      if (view) {
        view
          .animate(motion.stateChange * 0.5, AnimationCurve.EaseOut, () => {
            view.setScale(0.985, 0.985, 1)
          })
          .startAnimation()
        view
          .animateSpring(motion.stateChange, 0.85, () => {
            view.setScale(1, 1, 1)
          })
          .startAnimation(motion.stateChange * 0.45)
      }
      onPressRef.current()
    }
  }, [tapGesture, motion.stateChange])

  useEffect(() => {
    return () => {
      tapGesture.dispose()
    }
  }, [tapGesture])

  return (
    <View>
      <View
        ref={rowRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          gap: spacing.md,
        }}
      >
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={destructive ? colors.error : colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={2}
          >
            {subtitle}
          </Text>
        </View>

        <Text
          color={destructive ? colors.error : colors.onSurfaceVariant}
          fontSize={typography.labelLg.fontSize}
          lineHeight={typography.labelLg.lineHeight}
          fontWeight={typography.labelLg.fontWeight}
        >
          ›
        </Text>
      </View>

      {!isLast ? (
        <View
          layout={{ height: 1, marginHorizontal: spacing.lg }}
          style={{ background: colors.outlineVariant }}
        />
      ) : null}
    </View>
  )
}

export function PerfilConfigScreen({ navigation: propNavigation }: PerfilConfigScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<RootStackParamList, 'PerfilConfig'>>()
  const navigation = propNavigation ?? hookNavigation

  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const profileName = useProfileName()
  const { recoveryRawJson } = useFinancialFlags()
  const {
    setThemeMode,
    setHorizonDays,
    setProfileName,
    setQuickAddOverlayEnabled,
    setExperienceMode,
    setPayCycleDays,
    setReminderSettings,
  } = useFinancialActions()
  const reminderPermission = useReminderPermission()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()

  const quickAddOverlay = useMemo(() => new QuickAddOverlay(), [])
  const savedPaydays = preferences.payCycleDays ?? []
  const savedPaydayChoice: PaydayChoice =
    savedPaydays.length === 0
      ? '15/30'
      : savedPaydays.length === 2 && savedPaydays[0] === 15 && savedPaydays[1] === 30
        ? '15/30'
        : savedPaydays.length === 1 && savedPaydays[0] === 30
          ? '30'
          : savedPaydays.length === 1 && savedPaydays[0] === 15
            ? '15'
            : 'custom'
  const [customPaydays, setCustomPaydays] = useState(
    savedPaydays.length > 0 && savedPaydayChoice === 'custom',
  )
  const [customDayOne, setCustomDayOne] = useState(String(savedPaydays[0] ?? 15))
  const [customDayTwo, setCustomDayTwo] = useState(
    savedPaydays[1] !== undefined ? String(savedPaydays[1]) : '',
  )
  const [overlayPermission, setOverlayPermission] = useState(() =>
    quickAddOverlay.canDrawOverlays(),
  )
  const [pendingOverlayEnable, setPendingOverlayEnable] = useState(false)

  const messageInbox = useMemo(() => new MessageInbox(), [])
  const {
    settings: inboxSettings,
    setCaptureEnabled,
    setAllowedPackages,
    setSmsCaptureEnabled,
  } = useInbox()
  const { settings: receiptSettings, setAutoRegister } = useReceipts()
  const [inboxSupported] = useState(() => messageInbox.isSupported())
  const [messagingApps] = useState<MessagingApp[]>(() => {
    if (!inboxSupported) return []
    try {
      return messageInbox.listMessagingApps()
    } catch {
      // A failing query must not take the settings screen down.
      return []
    }
  })
  const [hasNotificationAccess, setHasNotificationAccess] = useState(
    () => inboxSupported && messageInbox.hasNotificationAccess(),
  )
  const [pendingAccessRequest, setPendingAccessRequest] = useState(false)
  const [hasSmsPermission, setHasSmsPermission] = useState(
    () => inboxSupported && messageInbox.hasSmsPermission(),
  )
  const [pendingSmsPermission, setPendingSmsPermission] = useState(false)

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      setOverlayPermission(quickAddOverlay.canDrawOverlays())
    })
    return unsubscribe
  }, [navigation, quickAddOverlay])

  useEffect(() => {
    if (!inboxSupported) return
    const unsubscribe = navigation.addListener('focus', () => {
      setHasNotificationAccess(messageInbox.hasNotificationAccess())
      setHasSmsPermission(messageInbox.hasSmsPermission())
    })
    return unsubscribe
  }, [inboxSupported, messageInbox, navigation])

  useEffect(() => {
    if (!inboxSupported || !pendingAccessRequest) return
    const timer = setInterval(() => {
      if (!messageInbox.hasNotificationAccess()) return
      setHasNotificationAccess(true)
      setPendingAccessRequest(false)
    }, 500)
    return () => clearInterval(timer)
  }, [inboxSupported, messageInbox, pendingAccessRequest])

  useEffect(() => {
    if (!inboxSupported || !pendingSmsPermission) return
    const timer = setInterval(() => {
      if (!messageInbox.hasSmsPermission()) return
      setHasSmsPermission(true)
      setPendingSmsPermission(false)
      setSmsCaptureEnabled(true)
    }, 500)
    return () => clearInterval(timer)
  }, [inboxSupported, messageInbox, pendingSmsPermission, setSmsCaptureEnabled])

  const handleSmsCaptureToggle = (next: boolean) => {
    if (!next) {
      setPendingSmsPermission(false)
      setSmsCaptureEnabled(false)
      return
    }
    if (hasSmsPermission) {
      setSmsCaptureEnabled(true)
      return
    }
    setPendingSmsPermission(true)
    messageInbox.requestSmsPermission()
  }

  const setSourceEnabled = (packageName: string, enabled: boolean) => {
    const current = inboxSettings.allowedPackages
    setAllowedPackages(
      enabled ? [...current, packageName] : current.filter((entry) => entry !== packageName),
    )
  }

  useEffect(() => {
    if (!pendingOverlayEnable) return
    const timer = setInterval(() => {
      if (!quickAddOverlay.canDrawOverlays()) return
      setOverlayPermission(true)
      setPendingOverlayEnable(false)
      setQuickAddOverlayEnabled(true)
      if (!quickAddOverlay.hasNotificationPermission()) {
        quickAddOverlay.requestNotificationPermission()
      }
      quickAddOverlay.startOverlay(true)
    }, 500)
    return () => clearInterval(timer)
  }, [pendingOverlayEnable, quickAddOverlay, setQuickAddOverlayEnabled])

  const handleOverlayToggle = (next: boolean) => {
    if (!next) {
      setPendingOverlayEnable(false)
      setQuickAddOverlayEnabled(false)
      quickAddOverlay.stopOverlay()
      return
    }
    const granted = quickAddOverlay.canDrawOverlays()
    setOverlayPermission(granted)
    if (!granted) {
      setPendingOverlayEnable(true)
      quickAddOverlay.openOverlaySettings()
      return
    }
    setQuickAddOverlayEnabled(true)
    if (!quickAddOverlay.hasNotificationPermission()) {
      quickAddOverlay.requestNotificationPermission()
    }
    quickAddOverlay.startOverlay(true)
  }

  const overlayEnabled = preferences.quickAddOverlayEnabled && overlayPermission

  const statusSummary = state.initialized
    ? `${state.rules.length} regla${state.rules.length === 1 ? '' : 's'} · ${state.debts.length} deuda${state.debts.length === 1 ? '' : 's'}`
    : 'Inicio guiado sin datos personales'

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.lg,
            paddingBottom: Math.max(insets.bottom, 20) + keyboardInset + spacing.xl,
            gap: spacing.lg,
          }}
        >
          {/* Profile identity & optional local display name */}
          <View layout={{ gap: spacing.md }}>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.lg }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: spacing.md,
                }}
              >
                <AvatarBadge name={profileName} size={52} />
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.headlineMd.fontSize}
                    lineHeight={typography.headlineMd.lineHeight}
                    fontWeight={typography.headlineMd.fontWeight}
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
                label="Nombre visible (opcional)"
                value={profileName}
                placeholder="Ej. Tu nombre o iniciales"
                accessibilityLabel="Nombre visible opcional"
                syncFromProp={profileName === ''}
                onChangeText={setProfileName}
                hint="Se usa solo para personalizar el avatar local en este dispositivo."
              />
            </Card>
          </View>

          {/* Preferences */}
          <View layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              numberOfLines={1}
            >
              Preferencias
            </Text>

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Modo de color
              </Text>
              <SegmentedControl<ThemeMode>
                options={THEME_OPTIONS}
                value={preferences.themeMode}
                onChange={setThemeMode}
                fullWidth
              />
            </View>

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Horizonte predeterminado
              </Text>
              <SegmentedControl<'90' | '365'>
                options={HORIZON_OPTIONS}
                value={preferences.defaultHorizonDays === 90 ? '90' : '365'}
                onChange={(val) => setHorizonDays(val === '90' ? 90 : 365)}
                fullWidth
              />
            </View>

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Experiencia
              </Text>
              <SegmentedControl<ExperienceMode>
                options={EXPERIENCE_OPTIONS}
                value={preferences.experience}
                onChange={setExperienceMode}
                fullWidth
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Simple oculta escenarios, tasas y opciones legales. Tus datos no cambian.
              </Text>
            </View>

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Recordatorios
              </Text>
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
                      Pagos, corte de tarjeta y cierre de ciclo.
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={preferences.remindersEnabled ?? false}
                    onValueChange={(value) => {
                      setReminderSettings({ enabled: value })
                      if (value) reminderPermission.request()
                    }}
                    accessibilityLabel="Activar recordatorios"
                  />
                </View>
                {preferences.remindersEnabled && !reminderPermission.permission ? (
                  <Button
                    title="Activar notificaciones del sistema"
                    variant="tonal"
                    size="sm"
                    onPress={reminderPermission.request}
                  />
                ) : null}
                <Button
                  title="Ver próximos recordatorios"
                  variant="secondary"
                  size="sm"
                  onPress={() => navigation.navigate('RecordatoriosSheet')}
                />
              </Card>
            </View>

            <View layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Días de pago
              </Text>
              <SegmentedControl<PaydayChoice>
                options={PAYDAY_OPTIONS}
                value={customPaydays ? 'custom' : savedPaydayChoice}
                onChange={(choice) => {
                  if (choice === 'custom') {
                    setCustomPaydays(true)
                    return
                  }
                  setCustomPaydays(false)
                  setPayCycleDays(choice === '15/30' ? [15, 30] : choice === '30' ? [30] : [15])
                }}
                fullWidth
              />
              {customPaydays ? (
                <View layout={{ flexDirection: 'row', gap: spacing.md }}>
                  <TextField
                    label="Día 1"
                    value={customDayOne}
                    onChangeText={(text) => {
                      setCustomDayOne(text)
                      setPayCycleDays(paymentDaysFromInput(text, customDayTwo))
                    }}
                    onBeforeTextChange={(edit) =>
                      edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                    }
                    layout={{ flex: 1 }}
                  />
                  <TextField
                    label="Día 2 (opcional)"
                    value={customDayTwo}
                    onChangeText={(text) => {
                      setCustomDayTwo(text)
                      setPayCycleDays(paymentDaysFromInput(customDayOne, text))
                    }}
                    onBeforeTextChange={(edit) =>
                      edit.proposedText.replace(/[^0-9]/g, '').slice(0, 2)
                    }
                    layout={{ flex: 1 }}
                  />
                </View>
              ) : null}
              {customPaydays ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  {describePaymentDays(paymentDaysFromInput(customDayOne, customDayTwo))}
                </Text>
              ) : null}
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Se usa si todavía no has registrado tu salario. Con un salario, mandan sus fechas.
              </Text>
            </View>
          </View>

          {/* Quick-add overlay (Android only) */}
          {Platform.OS === 'android' ? (
            <View layout={{ gap: spacing.md }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={1}
              >
                Acceso rápido
              </Text>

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
                      numberOfLines={1}
                    >
                      Botón flotante
                    </Text>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                      numberOfLines={3}
                    >
                      {overlayEnabled
                        ? 'Activo. Se oculta cuando SanQuincena está abierta.'
                        : pendingOverlayEnable
                          ? 'Concede el permiso y vuelve a la app para activarlo.'
                          : 'Registra movimientos desde cualquier app con una burbuja flotante.'}
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={overlayEnabled}
                    onValueChange={handleOverlayToggle}
                    accessibilityLabel="Botón flotante sobre otras apps"
                  />
                </View>

                {!overlayPermission ? (
                  <Button
                    title="Conceder permiso para mostrarse sobre otras apps"
                    variant="secondary"
                    fullWidth
                    onPress={() => {
                      setPendingOverlayEnable(true)
                      quickAddOverlay.openOverlaySettings()
                    }}
                  />
                ) : null}

                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  Requiere una notificación permanente mientras la burbuja esté activa.
                </Text>
              </Card>
            </View>
          ) : null}

          {/* Transaction detection (Android only, when the native module supports it) */}
          {inboxSupported ? (
            <View layout={{ gap: spacing.md }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                }}
              >
                <Text
                  color={colors.onSurface}
                  fontSize={typography.headlineMd.fontSize}
                  lineHeight={typography.headlineMd.lineHeight}
                  fontWeight={typography.headlineMd.fontWeight}
                  numberOfLines={2}
                  layout={{ flex: 1 }}
                >
                  Detección de transacciones
                </Text>
                <Badge
                  label={hasNotificationAccess ? 'Acceso activo' : 'Sin acceso'}
                  tone={hasNotificationAccess ? 'primary' : 'warning'}
                  size="sm"
                />
              </View>

              <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
                <View layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                  >
                    Acceso a notificaciones
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    fontWeight={typography.bodySm.fontWeight}
                    lineHeight={typography.bodySm.lineHeight}
                    numberOfLines={3}
                  >
                    {hasNotificationAccess
                      ? 'SanQuincena puede leer las notificaciones de las apps seleccionadas.'
                      : pendingAccessRequest
                        ? 'Concede el permiso y vuelve a la app para activarlo.'
                        : 'Concede el acceso para detectar compras e ingresos sin abrir el banco.'}
                  </Text>
                </View>

                <Button
                  title="Abrir acceso a notificaciones"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    setPendingAccessRequest(true)
                    messageInbox.openNotificationAccessSettings()
                  }}
                />

                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

                <ToggleSwitch
                  value={inboxSettings.captureEnabled}
                  onValueChange={setCaptureEnabled}
                  label="Capturar notificaciones"
                  accessibilityLabel="Capturar notificaciones bancarias"
                />

                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  Los mensajes detectados quedan en la bandeja para que los confirmes o ignores.
                </Text>
              </Card>

              <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                  numberOfLines={1}
                >
                  Bancos
                </Text>
                {BANK_APPS.map((bank) => (
                  <ToggleSwitch
                    key={bank.packageName}
                    value={inboxSettings.allowedPackages.includes(bank.packageName)}
                    onValueChange={(enabled) => setSourceEnabled(bank.packageName, enabled)}
                    label={bank.label}
                    accessibilityLabel={`Detectar notificaciones de ${bank.label}`}
                  />
                ))}
              </Card>

              <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                    numberOfLines={1}
                    layout={{ flex: 1 }}
                  >
                    SMS del sistema
                  </Text>
                  <Badge
                    label={hasSmsPermission ? 'Permiso activo' : 'Sin permiso'}
                    tone={hasSmsPermission ? 'primary' : 'warning'}
                    size="sm"
                  />
                </View>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                  numberOfLines={4}
                >
                  {hasSmsPermission
                    ? 'SanQuincena puede leer los SMS que te envía el banco directamente.'
                    : pendingSmsPermission
                      ? 'Concede el permiso de SMS y vuelve a la app para activarlo.'
                      : 'Lee los SMS de tu banco directamente y los procesa en el teléfono. Nada se envía a un servidor. Funciona también en Android 15.'}
                </Text>
                {!hasSmsPermission ? (
                  <Button
                    title="Dar acceso a SMS"
                    variant="secondary"
                    fullWidth
                    onPress={() => {
                      setPendingSmsPermission(true)
                      messageInbox.requestSmsPermission()
                    }}
                  />
                ) : null}
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                <ToggleSwitch
                  value={inboxSettings.smsCaptureEnabled}
                  onValueChange={handleSmsCaptureToggle}
                  label="Capturar SMS"
                  accessibilityLabel="Capturar SMS de bancos"
                />
              </Card>

              <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                  numberOfLines={1}
                >
                  Mensajes y SMS
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  fontWeight={typography.bodySm.fontWeight}
                  lineHeight={typography.bodySm.lineHeight}
                  numberOfLines={3}
                >
                  Alternativa sin permiso de SMS: lee lo que notifique esa app. En Android 15 el
                  sistema puede ocultar el contenido; los duplicados se unifican.
                </Text>
                {messagingApps.length === 0 ? (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    fontWeight={typography.bodySm.fontWeight}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    No encontramos una app de mensajes instalada.
                  </Text>
                ) : (
                  messagingApps.map((app) => (
                    <ToggleSwitch
                      key={app.packageName}
                      value={inboxSettings.allowedPackages.includes(app.packageName)}
                      onValueChange={(enabled) => setSourceEnabled(app.packageName, enabled)}
                      label={app.label}
                      accessibilityLabel={`Detectar SMS de ${app.label}`}
                    />
                  ))
                )}
              </Card>

              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                Solo se leen las notificaciones de las apps seleccionadas y los SMS de bancos. Nada
                sale del teléfono.
              </Text>
            </View>
          ) : null}

          {/* Receipt OCR */}
          <View layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={2}
                layout={{ flex: 1 }}
              >
                Comprobantes
              </Text>
              <Badge label="Local" tone="primary" size="sm" />
            </View>

            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
              <ToggleSwitch
                value={receiptSettings.autoRegister}
                onValueChange={setAutoRegister}
                label="Registrar automáticamente"
                accessibilityLabel="Registrar comprobantes automáticamente cuando la lectura sea clara"
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                Solo se registra cuando el total, la fecha y el comercio están claros. Si hay dudas,
                el comprobante queda en la bandeja para revisarlo.
              </Text>
            </Card>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {`El OCR se ejecuta en el teléfono. Las imágenes se guardan ${receiptSettings.imageRetentionDays} días y luego se eliminan. Nada sale del dispositivo.`}
            </Text>
          </View>
          {/* Work benefits */}
          <View layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              numberOfLines={1}
            >
              Trabajo
            </Text>
            <Card variant="surface" padding={0}>
              <SettingsActionRow
                title="Prestaciones sociales"
                subtitle="Prima, cesantías, intereses, vacaciones y liquidación"
                isLast
                onPress={() => navigation.navigate('Prestaciones')}
              />
            </Card>
          </View>

          {/* Backup & data */}
          <View layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
                numberOfLines={1}
              >
                Respaldo y datos
              </Text>
              <Badge label="Guardado automático" tone="primary" size="sm" />
            </View>

            {recoveryRawJson !== undefined ? (
              <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodyMd.fontSize}
                  fontWeight={typography.bodyMd.fontWeight}
                  lineHeight={typography.bodyMd.lineHeight}
                >
                  Se conservó una copia original que la aplicación no pudo leer. Guárdala antes de
                  reiniciar o restaurar.
                </Text>
                <Button
                  title="Recuperar copia original"
                  variant="secondary"
                  fullWidth
                  onPress={() => navigation.navigate('RespaldoJsonSheet')}
                />
              </Card>
            ) : null}

            <Card variant="surface" padding={0}>
              <SettingsActionRow
                title="Exportar respaldo en JSON"
                subtitle="Genera una copia completa de tu estado y preferencias"
                onPress={() => navigation.navigate('RespaldoJsonSheet')}
              />
              <SettingsActionRow
                title="Importar respaldo JSON"
                subtitle="Restaura desde una copia JSON validada"
                onPress={() => navigation.navigate('RespaldoJsonSheet')}
              />
              <SettingsActionRow
                title="Cargar datos de ejemplo"
                subtitle="Explora un escenario genérico de flujo a 12 meses"
                onPress={() => navigation.navigate('RespaldoJsonSheet')}
              />
              <SettingsActionRow
                title="Reiniciar todos los datos"
                subtitle="Borra el almacenamiento local y vuelve al inicio guiado"
                destructive
                isLast
                onPress={() => navigation.navigate('RespaldoJsonSheet')}
              />
            </Card>

            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              Toda tu información financiera se almacena de forma síncrona y privada en este
              dispositivo.
            </Text>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
