import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Platform } from 'nitro-ui-core'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { type TextInputRef, useKeyboardInset, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SegmentedControl } from '../../components/ui'
import type {
  PerfilTabId,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
  useProfileName,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useMessageInboxPermissions } from '../../state/useMessageInboxPermissions'
import { useReminderPermission } from '../../state/useReminderPermission'
import { useTheme } from '../../theme/tokens'
import { CapturaTab } from './CapturaTab'
import { summarizeBanks, summarizeMessaging } from './captureSources'
import { PerfilPager } from './PerfilPager'
import { PerfilTab } from './PerfilTab'
import { PreferenciasTab } from './PreferenciasTab'
import { PERFIL_TABS, perfilTabIndex, TAB_OPTIONS, tabFromRouteParam } from './perfilTabs'

export interface PerfilConfigScreenProps {
  navigation?: StackNavigationProp<RootStackParamList, 'PerfilConfig'>
}

export function PerfilConfigScreen({ navigation: propNavigation }: PerfilConfigScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<RootStackParamList, 'PerfilConfig'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PerfilConfig'>>()
  const [tab, setTab] = useState<PerfilTabId>(() => tabFromRouteParam(route.params?.tab))
  const routeTabParam = route.params?.tab
  useEffect(() => {
    setTab(tabFromRouteParam(routeTabParam))
  }, [routeTabParam])

  // MainActivity does not set adjustResize, so the IME inset stays 0 here and
  // cannot guard the pager: changing tab dismisses the keyboard instead.
  const nameInputRef = useRef<TextInputRef | null>(null)
  const handleTabChange = useCallback((next: PerfilTabId) => {
    try {
      nameInputRef.current?.blur()
    } catch {
      // Already released by the renderer.
    }
    setTab(next)
  }, [])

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
    setReminderSettings,
  } = useFinancialActions()
  const reminderPermission = useReminderPermission()
  const { colors, spacing } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()

  const quickAddOverlay = useMemo(() => new QuickAddOverlay(), [])
  const [overlayPermission, setOverlayPermission] = useState(() =>
    quickAddOverlay.canDrawOverlays(),
  )
  const [pendingOverlayEnable, setPendingOverlayEnable] = useState(false)

  const { settings: inboxSettings, setCaptureEnabled } = useInbox()
  const { settings: receiptSettings, setAutoRegister } = useReceipts()
  const capturePermissions = useMessageInboxPermissions()

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      setOverlayPermission(quickAddOverlay.canDrawOverlays())
    })
    return unsubscribe
  }, [navigation, quickAddOverlay])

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

  const handleOverlayGrantPermission = () => {
    setPendingOverlayEnable(true)
    quickAddOverlay.openOverlaySettings()
  }

  const overlayEnabled = preferences.quickAddOverlayEnabled && overlayPermission
  const overlaySubtitle = pendingOverlayEnable
    ? 'Concede el permiso y vuelve a la app'
    : !overlayPermission
      ? 'Sin permiso para flotar sobre otras apps'
      : undefined

  const statusSummary = state.initialized
    ? `${state.rules.length} regla${state.rules.length === 1 ? '' : 's'} · ${state.debts.length} deuda${state.debts.length === 1 ? '' : 's'}`
    : 'Inicio guiado sin datos personales'

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <View
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.lg,
          paddingBottom: spacing.md,
        }}
      >
        <SegmentedControl<PerfilTabId>
          options={TAB_OPTIONS}
          value={tab}
          onChange={handleTabChange}
          fullWidth
        />
      </View>

      <PerfilPager
        activeIndex={perfilTabIndex(tab)}
        onIndexChange={(index) => handleTabChange(PERFIL_TABS[index])}
        bottomInset={Math.max(insets.bottom, 20) + keyboardInset + spacing.xl}
        pages={[
          <PerfilTab
            key="perfil"
            profileName={profileName}
            statusSummary={statusSummary}
            onChangeName={setProfileName}
            nameInputRef={nameInputRef}
            recoveryRawJson={recoveryRawJson}
            onOpenPrestaciones={() => navigation.navigate('Prestaciones')}
            onOpenSaldoInicial={() => navigation.navigate('AjustarSaldoSheet')}
            onOpenRespaldo={() => navigation.navigate('RespaldoJsonSheet')}
          />,
          <PreferenciasTab
            key="preferencias"
            themeMode={preferences.themeMode}
            onThemeChange={setThemeMode}
            horizonDays={preferences.defaultHorizonDays}
            onHorizonChange={setHorizonDays}
            experience={preferences.experience}
            onExperienceChange={setExperienceMode}
            remindersEnabled={preferences.remindersEnabled ?? false}
            onRemindersToggle={(value) => {
              setReminderSettings({ enabled: value })
              if (value) reminderPermission.request()
            }}
            reminderPermissionMissing={
              (preferences.remindersEnabled ?? false) && !reminderPermission.permission
            }
            onRequestReminderPermission={reminderPermission.request}
            onOpenRecordatorios={() => navigation.navigate('RecordatoriosSheet')}
            payCycleDays={preferences.payCycleDays ?? []}
            onOpenDiasPago={() => navigation.navigate('DiasPagoSheet')}
            showOverlay={Platform.OS === 'android'}
            overlayEnabled={overlayEnabled}
            overlaySubtitle={overlaySubtitle}
            overlayPermission={overlayPermission}
            onOverlayToggle={handleOverlayToggle}
            onOverlayGrantPermission={handleOverlayGrantPermission}
          />,
          <CapturaTab
            key="captura"
            inboxSupported={capturePermissions.supported}
            captureEnabled={inboxSettings.captureEnabled}
            onCaptureToggle={setCaptureEnabled}
            hasNotificationAccess={capturePermissions.hasNotificationAccess}
            pendingAccessRequest={capturePermissions.pendingAccessRequest}
            onOpenNotificationAccess={capturePermissions.openNotificationAccessSettings}
            banksValue={summarizeBanks(inboxSettings.allowedPackages)}
            onOpenBancos={() => navigation.navigate('BancosSheet')}
            messagingValue={summarizeMessaging(
              inboxSettings.smsCaptureEnabled,
              inboxSettings.allowedPackages,
              capturePermissions.messagingApps,
            )}
            onOpenMensajes={() => navigation.navigate('MensajesSheet')}
            autoRegister={receiptSettings.autoRegister}
            onAutoRegisterChange={setAutoRegister}
            imageRetentionDays={receiptSettings.imageRetentionDays}
          />,
        ]}
      />
    </View>
  )
}
