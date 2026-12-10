import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Platform } from 'nitro-ui-core'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  GestureRecognizerState,
  PanGestureRecognizer,
  ScrollView,
  ScrollViewContent,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { EnteringView, SegmentedControl } from '../../components/ui'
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
import { PerfilTab } from './PerfilTab'
import { PreferenciasTab } from './PreferenciasTab'
import {
  decideSwipeTab,
  PERFIL_TABS,
  perfilTabIndex,
  shouldBeginTabSwipe,
  TAB_OPTIONS,
  tabFromRouteParam,
} from './perfilTabs'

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

  // Discrete horizontal swipe between tabs: the pan is only claimed when the
  // motion is clearly horizontal, so vertical scroll, taps and the TextField
  // keep their gestures. Pans starting on the screen edges are ignored so
  // the predictive-back edge gesture keeps priority there.
  const [tabPan, setTabPan] = useState(() => new PanGestureRecognizer())
  const tabPanRecreateRef = useRef(0)
  const tabRef = useRef(tab)
  tabRef.current = tab
  const keyboardInsetRef = useRef(keyboardInset)
  keyboardInsetRef.current = keyboardInset

  useEffect(() => {
    try {
      tabPan.minimumNumberOfTouches = 1
      tabPan.maximumNumberOfTouches = 1
      tabPan.gestureRecognizerShouldBegin = (recognizer, view) => {
        if (keyboardInsetRef.current > 0) return false
        const location = recognizer.locationInAttachedView()
        const width = view.getFrame().width
        if (width > 0 && (location.x < 24 || location.x > width - 24)) return false
        const translation = recognizer.translation(view)
        const velocity = recognizer.velocity(view)
        return shouldBeginTabSwipe(translation.x, translation.y, velocity.x, velocity.y)
      }
      tabPan.onPan = (recognizer, view) => {
        if (recognizer.state !== GestureRecognizerState.Ended) return
        const translation = recognizer.translation(view)
        const velocity = recognizer.velocity(view)
        const current = perfilTabIndex(tabRef.current)
        const target = decideSwipeTab({
          translationX: translation.x,
          velocityX: velocity.x,
          currentIndex: current,
          tabCount: PERFIL_TABS.length,
        })
        if (target !== current) setTab(PERFIL_TABS[target])
      }
      tabPanRecreateRef.current = 0
    } catch {
      // The renderer may have released the gesture; recreate it like
      // ProjectionChart does, capped so a dead renderer cannot loop.
      if (tabPanRecreateRef.current < 3) {
        tabPanRecreateRef.current += 1
        setTabPan(new PanGestureRecognizer())
      }
    }
  }, [tabPan])

  useEffect(() => {
    return () => {
      try {
        tabPan.dispose()
      } catch {
        // Already released by the renderer.
      }
    }
  }, [tabPan])

  const tabPanRecognizers = useMemo(() => [tabPan], [tabPan])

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
          onChange={setTab}
          fullWidth
        />
      </View>

      <View layout={{ flex: 1 }} gestureRecognizers={tabPanRecognizers} isUserInteractionEnabled>
        <ScrollView key={tab} layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <ScrollViewContent
            layout={{
              paddingHorizontal: spacing.pageMargin,
              paddingBottom: Math.max(insets.bottom, 20) + keyboardInset + spacing.xl,
            }}
          >
            <EnteringView key={tab}>
              {tab === 'perfil' ? (
                <PerfilTab
                  profileName={profileName}
                  statusSummary={statusSummary}
                  onChangeName={setProfileName}
                  recoveryRawJson={recoveryRawJson}
                  onOpenPrestaciones={() => navigation.navigate('Prestaciones')}
                  onOpenRespaldo={() => navigation.navigate('RespaldoJsonSheet')}
                />
              ) : tab === 'preferencias' ? (
                <PreferenciasTab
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
                />
              ) : (
                <CapturaTab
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
                />
              )}
            </EnteringView>
          </ScrollViewContent>
        </ScrollView>
      </View>
    </View>
  )
}
