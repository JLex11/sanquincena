import { QuickAddOverlay } from 'app-quickaddoverlay'
import { ReceiptScanner } from 'app-receiptscanner'
import { Platform } from 'nitro-ui-core'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  type TextInputRef,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  Badge,
  Button,
  DangerAction,
  ProgressBar,
  SegmentedControl,
  SheetBackButton,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface } from '../../components/ui/TabSurface'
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
import { type LocalModelDownloadProgress, useLocalModel } from '../../state/LocalModelStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useMessageInboxPermissions } from '../../state/useMessageInboxPermissions'
import { useReminderPermission } from '../../state/useReminderPermission'
import {
  DEFAULT_LOCAL_MODEL_FILENAME,
  DEFAULT_LOCAL_MODEL_SHA256,
  DEFAULT_LOCAL_MODEL_URL,
} from '../../storage/localModelRepository'
import { useTheme } from '../../theme/tokens'
import { CapturaTab } from './CapturaTab'
import { summarizeBanks, summarizeMessaging } from './captureSources'
import { PerfilPager } from './PerfilPager'
import { PerfilTab } from './PerfilTab'
import { PreferenciasTab } from './PreferenciasTab'
import {
  PERFIL_TABS,
  perfilTabIndex,
  profilePanels,
  TAB_OPTIONS,
  tabFromRouteParam,
} from './perfilTabs'

function formatModelMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MiB'
  const megabytes = bytes / (1024 * 1024)
  return `${megabytes >= 100 ? Math.round(megabytes) : megabytes.toFixed(1)} MiB`
}

function formatRamGigabytes(totalRamMb: number): string {
  if (!Number.isFinite(totalRamMb) || totalRamMb <= 0) return 'RAM desconocida'
  const gigabytes = totalRamMb / 1024
  return `${Number.isInteger(gigabytes) ? gigabytes.toFixed(0) : gigabytes.toFixed(1)} GB`
}

function downloadFraction(progress: LocalModelDownloadProgress | null): number {
  if (progress === null) return 0
  if (progress.progress >= 0) return Math.min(1, progress.progress)
  if (progress.totalBytes > 0) {
    return Math.min(1, Math.max(0, progress.bytesDownloaded / progress.totalBytes))
  }
  return 0
}

/**
 * Settings for the opt-in model shared by the assistant, inbox and receipts.
 */
function LocalAssistantSection() {
  const {
    enabled,
    setEnabled,
    deviceProfile,
    status,
    downloadProgress,
    isDownloading,
    downloadError,
    modelUrl,
    expectedSha256,
    downloadModel,
    cancelDownload,
    deleteModel,
    misses,
    clearMisses,
    exportMissesJsonl,
  } = useLocalModel()
  const { colors, spacing, typography } = useTheme()
  const [urlDraft, setUrlDraft] = useState(modelUrl)
  const [copiedMisses, setCopiedMisses] = useState(false)
  const totalMissOccurrences = useMemo(
    () => misses.reduce((sum, item) => sum + item.count, 0),
    [misses],
  )

  const handleCopyMisses = () => {
    const payload = exportMissesJsonl()
    if (payload === '') return
    try {
      const scanner = new ReceiptScanner()
      void scanner.copyTextToClipboard(payload).then((ok) => {
        if (ok) setCopiedMisses(true)
      })
    } catch {
      // Clipboard unavailable outside native runtime.
    }
  }

  const trimmedUrl = urlDraft.trim()
  const defaultSelected = trimmedUrl === DEFAULT_LOCAL_MODEL_URL
  const currentInstalled = status.installed && status.modelFileName === DEFAULT_LOCAL_MODEL_FILENAME
  const trimmedSha = defaultSelected
    ? DEFAULT_LOCAL_MODEL_SHA256
    : trimmedUrl === modelUrl
      ? expectedSha256
      : ''
  const downloadTitle =
    defaultSelected && status.installed
      ? currentInstalled
        ? 'Reinstalar'
        : 'Actualizar'
      : 'Descargar'
  const canDownload = deviceProfile.supported && trimmedUrl !== '' && !isDownloading
  const fraction = downloadFraction(downloadProgress)
  const downloadedMb =
    downloadProgress !== null ? downloadProgress.bytesDownloaded / (1024 * 1024) : 0
  const totalMb =
    downloadProgress !== null && downloadProgress.totalBytes > 0
      ? downloadProgress.totalBytes / (1024 * 1024)
      : 0

  const handleDownload = () => {
    if (!canDownload) return
    void downloadModel(trimmedUrl, trimmedSha)
  }

  return (
    <View layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
      >
        Asistente local (Beta)
      </Text>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Ayuda a interpretar mensajes del Asistente, avisos del Buzón y comprobantes en tu teléfono.
      </Text>

      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Badge
          label={deviceProfile.supported ? 'Compatible' : 'No compatible'}
          tone={deviceProfile.supported ? 'primary' : 'warning'}
        />
        <Badge
          label={
            currentInstalled ? 'v3.1 instalado' : status.installed ? 'Instalado' : 'No instalado'
          }
          tone={status.installed ? 'primary' : 'neutral'}
        />
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        {deviceProfile.supported
          ? `${formatRamGigabytes(deviceProfile.totalRamMb)} de RAM · ${deviceProfile.recommendedThreads} hilos recomendados`
          : deviceProfile.reason ||
            'Este dispositivo no tiene recursos suficientes para el modelo.'}
      </Text>

      {status.installed ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          Ocupa {formatModelMegabytes(status.sizeBytes)} en el teléfono.
        </Text>
      ) : null}

      {isDownloading ? (
        <View layout={{ gap: spacing.xs }}>
          <ProgressBar value={fraction} />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {totalMb > 0
              ? `${Math.round(fraction * 100)}% · ${downloadedMb.toFixed(1)} de ${totalMb.toFixed(1)} MiB`
              : 'Descargando…'}
          </Text>
        </View>
      ) : null}

      {downloadError !== null ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {downloadError}
        </Text>
      ) : null}

      <ToggleSwitch
        value={enabled}
        onValueChange={setEnabled}
        disabled={!deviceProfile.supported}
        label="Activar respaldo local"
        accessibilityLabel="Activar respaldo local del asistente"
      />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        En el Asistente se usa al enviar. En Buzón y Comprobantes puede completar sugerencias que
        requieren revisión.
      </Text>

      <TextField
        label="URL del archivo .gguf"
        value={urlDraft}
        onChangeText={setUrlDraft}
        placeholder="https://…/modelo.gguf"
        hint={
          !trimmedUrl
            ? 'Escribe la URL del modelo para habilitar la descarga.'
            : defaultSelected
              ? 'v3.1 · 146 MiB. Se verificará el SHA-256 del archivo.'
              : trimmedSha !== ''
                ? 'Se verificará el SHA-256 del archivo.'
                : 'Sin SHA-256 configurado: el archivo se acepta sin verificar.'
        }
        accessibilityLabel="URL del archivo del modelo local"
      />

      {isDownloading ? (
        <Button title="Cancelar descarga" variant="secondary" fullWidth onPress={cancelDownload} />
      ) : (
        <View layout={{ gap: spacing.sm }}>
          <Button
            title={downloadTitle}
            variant="tonal"
            disabled={!canDownload}
            onPress={handleDownload}
            fullWidth
          />
          {status.installed ? (
            <DangerAction
              title="Eliminar modelo local"
              onConfirm={() => {
                setEnabled(false)
                void deleteModel()
              }}
            />
          ) : null}
        </View>
      )}

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        La descarga puede tardar unos minutos. Después funciona sin conexión. El modelo v3.1 está
        sujeto a los Términos de uso de Gemma en gemma.ai/resources/terms.
      </Text>

      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {misses.length === 0
            ? 'Casos guardados para revisión: 0 (solo en este teléfono).'
            : `Casos guardados para revisión: ${misses.length} únicos (${totalMissOccurrences} en total).`}
        </Text>
        {misses.length > 0 ? (
          <View layout={{ gap: spacing.sm }}>
            <Button
              title={copiedMisses ? 'Copiado JSONL' : 'Copiar JSONL'}
              variant="secondary"
              onPress={handleCopyMisses}
              fullWidth
            />
            <DangerAction
              title="Limpiar casos de revisión"
              onConfirm={() => {
                setCopiedMisses(false)
                clearMisses()
              }}
            />
          </View>
        ) : null}
      </View>
    </View>
  )
}

export interface PerfilConfigScreenProps {
  navigation?: StackNavigationProp<RootStackParamList, 'PerfilConfig'>
}

export function PerfilConfigScreen({ navigation: propNavigation }: PerfilConfigScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<RootStackParamList, 'PerfilConfig'>>()
  const navigation = propNavigation ?? hookNavigation
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PerfilConfig'>>()
  const { recoveryRawJson } = useFinancialFlags()
  const routeTabParam = route.params?.tab ?? (recoveryRawJson !== undefined ? 'perfil' : undefined)
  const [tab, setTab] = useState<PerfilTabId>(() => tabFromRouteParam(routeTabParam))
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
  const {
    setThemeMode,
    setHorizonDays,
    setProfileName,
    setQuickAddOverlayEnabled,
    setExperienceMode,
    setReminderSettings,
  } = useFinancialActions()
  const reminderPermission = useReminderPermission()
  const { colors, spacing, radii, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()

  const quickAddOverlay = useMemo(() => new QuickAddOverlay(), [])
  const [overlayPermission, setOverlayPermission] = useState(() =>
    quickAddOverlay.canDrawOverlays(),
  )
  const [pendingOverlayEnable, setPendingOverlayEnable] = useState(false)

  const { settings: inboxSettings, setCaptureEnabled, setPromptOnCapture } = useInbox()
  const { settings: receiptSettings, setAutoRegister } = useReceipts()
  const capturePermissions = useMessageInboxPermissions()

  const handleCaptureToggle = (next: boolean) => {
    setCaptureEnabled(next)
    // Enabling capture is the moment prompts become useful; ask once here
    // instead of waiting for the next failed post.
    if (next && !capturePermissions.canPrompt) capturePermissions.requestPromptPermission()
  }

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

  const [editing, setEditing] = useState(false)
  const layout = useAdaptiveLayout()
  const split = layout.supportsColumns
  const compact = layout.headerMode === 'compact'
  const { gutter, menuWidth, panelWidth } = profilePanels(layout.contentWidth, split)
  const profile = (
    <View
      layout={{
        paddingTop: insets.top + spacing.xs,
        paddingHorizontal: spacing.pageMargin,
        paddingBottom: compact ? spacing.xs : spacing.lg,
        gap: compact ? spacing.xs : spacing.md,
      }}
      style={{ background: colors.primaryContainer }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
        <SheetBackButton label="Volver" onPress={() => navigation.goBack()} />
        <Text
          {...typography.titleLg}
          color={colors.onSurface}
          textAlign="center"
          layout={{ flex: 1 }}
        >
          Perfil
        </Text>
        <View layout={{ width: 44 }} />
      </View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          layout={{ width: 54, height: 54, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: colors.surface, cornerRadius: radii.full }}
        >
          <Icon
            name="user"
            layout={{ width: 26, height: 26 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
        {editing ? (
          <TextField
            layout={{ flex: 1 }}
            value={profileName}
            placeholder="Tu nombre o iniciales"
            accessibilityLabel="Nombre visible opcional"
            syncFromProp={profileName === ''}
            onChangeText={setProfileName}
            inputRef={nameInputRef}
          />
        ) : (
          <View layout={{ flex: 1, gap: spacing.xs }}>
            <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={1}>
              {profileName || 'Tu perfil'}
            </Text>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {statusSummary}
            </Text>
          </View>
        )}
        <Button
          variant="ghost"
          accessibilityLabel={editing ? 'Listo' : 'Editar nombre'}
          leftIcon={
            <Icon
              name={editing ? 'check' : 'edit'}
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.primary }}
            />
          }
          onPress={() => {
            setEditing(!editing)
            if (!editing) requestAnimationFrame(() => nameInputRef.current?.focus())
          }}
        />
      </View>
    </View>
  )
  return (
    <View
      layout={{
        flex: 1,
        flexDirection: split ? 'row' : 'column',
        marginLeft: layout.adaptive ? gutter + insets.left : 0,
        marginRight: layout.adaptive ? gutter + insets.right : 0,
      }}
      style={{ background: colors.surface }}
    >
      {split ? (
        <ScrollView
          layout={{ flex: 0, width: menuWidth }}
          style={{ background: colors.primaryContainer }}
          contentInsetAdjustmentBehavior="never"
        >
          <ScrollViewContent layout={{ paddingBottom: insets.bottom + keyboardInset + spacing.lg }}>
            {profile}
            <View layout={{ gap: spacing.sm, padding: spacing.pageMargin }}>
              {TAB_OPTIONS.map(({ value, label }) => (
                <Button
                  key={value}
                  variant={value === tab ? 'primary' : 'ghost'}
                  title={label}
                  accessibilityLabel={value === tab ? `${label}, seleccionada` : label}
                  onPress={() => handleTabChange(value)}
                  fullWidth
                />
              ))}
            </View>
          </ScrollViewContent>
        </ScrollView>
      ) : (
        profile
      )}
      {!split ? (
        <ConnectedSurface backdropColor={colors.primaryContainer}>
          <SegmentedControl<PerfilTabId>
            variant="tonal"
            options={TAB_OPTIONS}
            value={tab}
            onChange={handleTabChange}
            fullWidth
          />
        </ConnectedSurface>
      ) : null}

      <PerfilPager
        topInset={split ? insets.top : 0}
        panelWidth={
          layout.adaptive
            ? panelWidth
            : Platform.OS === 'android'
              ? layout.width || undefined
              : undefined
        }
        activeIndex={perfilTabIndex(tab)}
        onIndexChange={(index) => handleTabChange(PERFIL_TABS[index])}
        bottomInset={Math.max(insets.bottom, 20) + keyboardInset + spacing.xl}
        pages={[
          <View key="preferencias" layout={{ gap: spacing.lg }}>
            <PreferenciasTab
              onOpenPrestaciones={() => navigation.navigate('Prestaciones')}
              onOpenRespaldo={() => navigation.navigate('RespaldoJsonSheet')}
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
          </View>,
          <View key="captura" layout={{ gap: spacing.lg }}>
            <CapturaTab
              inboxSupported={capturePermissions.supported}
              captureEnabled={inboxSettings.captureEnabled}
              onCaptureToggle={handleCaptureToggle}
              hasNotificationAccess={capturePermissions.hasNotificationAccess}
              pendingAccessRequest={capturePermissions.pendingAccessRequest}
              onOpenNotificationAccess={capturePermissions.openNotificationAccessSettings}
              promptOnCapture={inboxSettings.promptOnCapture}
              onPromptOnCaptureChange={setPromptOnCapture}
              canPrompt={capturePermissions.canPrompt}
              promptsBlocked={capturePermissions.promptsBlocked}
              onRequestPromptPermission={capturePermissions.requestPromptPermission}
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
            <LocalAssistantSection />
          </View>,
          <PerfilTab
            key="perfil"
            recoveryRawJson={recoveryRawJson}
            onOpenSaldoInicial={() => navigation.navigate('AjustarSaldoSheet')}
            onOpenRespaldo={() => navigation.navigate('RespaldoJsonSheet')}
          />,
        ]}
      />
    </View>
  )
}
