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
import type { CloudAssistantModel } from '../../domain/cloudAssistant'
import { pocketDisplayLabelById } from '../../domain/pockets'
import type {
  PerfilTabId,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useCloudAssistant } from '../../state/CloudAssistantStore'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
  usePayCycle,
  useProfileName,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { type LocalModelDownloadProgress, useLocalModel } from '../../state/LocalModelStore'
import { useProfileActions, useProfileRegistry } from '../../state/ProfileStore'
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
import { PerfilTab } from './PerfilTab'
import { PreferenciasTab } from './PreferenciasTab'
import { paydaySetting, profileLayout, TAB_OPTIONS, tabFromRouteParam } from './perfilTabs'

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

const CLOUD_MODEL_OPTIONS: Array<{ value: CloudAssistantModel; label: string }> = [
  { value: 'gemini-3.5-flash-lite', label: 'Flash Lite' },
  { value: 'gemini-3.5-flash', label: 'Flash' },
]

/**
 * Settings for the optional BYOK Gemini NLU assistant.
 */
function CloudAssistantSection() {
  const state = useFinancialState()
  const {
    enabled,
    model,
    hasApiKey,
    maskedApiKey,
    setEnabled,
    setModel,
    saveApiKey,
    clearApiKey,
    testConnection,
    learnedPatterns,
    forgetLearnedPattern,
    clearLearnedPatterns,
    personalAliases,
    forgetPersonalAlias,
    clearPersonalAliases,
  } = useCloudAssistant()
  const { colors, spacing, typography } = useTheme()
  const [editingKey, setEditingKey] = useState(false)
  const [showLearned, setShowLearned] = useState(false)
  const [draftKey, setDraftKey] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const badgeLabel = enabled ? 'Activa' : hasApiKey ? 'Configurada' : 'Sin clave'
  const badgeTone = enabled ? 'primary' : 'neutral'
  const showKeyEditor = !hasApiKey || editingKey

  const handleSaveKey = () => {
    const trimmed = draftKey.trim()
    if (trimmed === '') {
      setKeyError('Pega una clave válida de Gemini.')
      return
    }
    setKeyError(null)
    setTestResult(null)
    saveApiKey(trimmed, { enable: true })
    setDraftKey('')
    setEditingKey(false)
  }

  const handleTest = () => {
    if (!hasApiKey || testing) return
    setTesting(true)
    setTestResult(null)
    void testConnection()
      .then((result) => {
        if (result.ok) {
          setTestResult({ ok: true, message: 'Conexión correcta con Gemini.' })
        } else {
          setTestResult({ ok: false, message: result.message })
        }
      })
      .catch(() => {
        setTestResult({ ok: false, message: 'No se pudo validar la clave. Intenta de nuevo.' })
      })
      .finally(() => {
        setTesting(false)
      })
  }

  return (
    <View layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
      >
        Asistente con Gemini (API propia)
      </Text>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Si activas Gemini, puede recibir lo que escribes al hacer una pausa, incluso antes de
        enviar. También recibe la fecha, nombres de bolsillos, deudas, metas y personas que te
        deben, y hasta tres mensajes anteriores con el contexto de tus consultas. Esto incluye los
        montos que escribas.
      </Text>

      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Badge label={badgeLabel} tone={badgeTone} />
        <Badge
          label={model === 'gemini-3.5-flash' ? 'Gemini 3.5 Flash' : 'Gemini 3.5 Flash Lite'}
          tone="neutral"
        />
      </View>

      <ToggleSwitch
        value={enabled}
        onValueChange={setEnabled}
        disabled={!hasApiKey}
        label="Activar Gemini en el asistente"
        accessibilityLabel="Activar Gemini en el asistente"
      />

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Se usa solo cuando las reglas locales no entienden bien una frase. Los cálculos siempre se
        hacen en el teléfono y cualquier registro exige tu confirmación.
      </Text>

      {showKeyEditor ? (
        <View layout={{ gap: spacing.sm }}>
          <TextField
            label="Clave API de Gemini"
            value={draftKey}
            onChangeText={(text) => {
              setDraftKey(text)
              if (keyError) setKeyError(null)
            }}
            placeholder="AIza…"
            error={keyError ?? undefined}
            hint="Se guarda solo en este dispositivo y no entra en respaldos."
            accessibilityLabel="Clave API de Gemini"
          />
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Guardar clave" variant="tonal" onPress={handleSaveKey} />
            {hasApiKey ? (
              <Button
                title="Cancelar"
                variant="secondary"
                onPress={() => {
                  setDraftKey('')
                  setKeyError(null)
                  setEditingKey(false)
                }}
              />
            ) : null}
          </View>
        </View>
      ) : (
        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            Clave guardada: {maskedApiKey}
          </Text>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Button
              title="Cambiar clave"
              variant="secondary"
              onPress={() => {
                setDraftKey('')
                setKeyError(null)
                setTestResult(null)
                setEditingKey(true)
              }}
            />
            <Button
              title={testing ? 'Probando…' : 'Probar conexión'}
              variant="secondary"
              disabled={!hasApiKey || testing}
              onPress={handleTest}
            />
          </View>
          <DangerAction
            title="Eliminar clave"
            onConfirm={() => {
              setTestResult(null)
              setKeyError(null)
              setDraftKey('')
              setEditingKey(false)
              clearApiKey()
            }}
          />
        </View>
      )}

      <View layout={{ gap: spacing.xs }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
        >
          Modelo
        </Text>
        <SegmentedControl<CloudAssistantModel>
          variant="tonal"
          options={CLOUD_MODEL_OPTIONS}
          value={model}
          onChange={(nextModel) => {
            setTestResult(null)
            setModel(nextModel)
          }}
          fullWidth
        />
      </View>

      {testResult !== null ? (
        <Text
          color={testResult.ok ? colors.primary : colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {testResult.message}
        </Text>
      ) : null}

      {learnedPatterns.length > 0 || personalAliases.length > 0 ? (
        <View layout={{ gap: spacing.xs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {`Frases aprendidas: ${learnedPatterns.length} · Alias personales: ${personalAliases.length}`}
          </Text>
          <Button
            title={showLearned ? 'Ocultar aprendidos' : 'Ver y administrar'}
            variant="secondary"
            onPress={() => setShowLearned((prev) => !prev)}
            fullWidth
          />
          {showLearned ? (
            <View layout={{ gap: spacing.xs }}>
              {learnedPatterns.map((item) => (
                <View
                  key={item.id}
                  layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                    layout={{ flex: 1 }}
                  >
                    {`${item.template} · ${item.hits}x`}
                  </Text>
                  <Button
                    title="Borrar"
                    variant="secondary"
                    onPress={() => forgetLearnedPattern(item.id)}
                  />
                </View>
              ))}
              {personalAliases.map((item) => (
                <View
                  key={item.id}
                  layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                >
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                    layout={{ flex: 1 }}
                  >
                    {`${item.alias} → ${
                      item.kind === 'pocket'
                        ? pocketDisplayLabelById(state, item.target)
                        : item.target
                    }`}
                  </Text>
                  <Button
                    title="Borrar"
                    variant="secondary"
                    onPress={() => forgetPersonalAlias(item.id)}
                  />
                </View>
              ))}
            </View>
          ) : null}
          <DangerAction
            title="Olvidar todo lo aprendido"
            onConfirm={() => {
              setShowLearned(false)
              clearLearnedPatterns()
              clearPersonalAliases()
            }}
          />
        </View>
      ) : null}
    </View>
  )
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
    downloadModel,
    cancelDownload,
    deleteModel,
    misses,
    clearMisses,
    exportMissesJsonl,
  } = useLocalModel()
  const { colors, spacing, typography } = useTheme()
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

  const currentInstalled = status.installed && status.modelFileName === DEFAULT_LOCAL_MODEL_FILENAME
  const downloadTitle = !status.installed
    ? 'Descargar'
    : currentInstalled
      ? 'Reinstalar'
      : 'Actualizar'
  const canDownload = deviceProfile.supported && !isDownloading
  const fraction = downloadFraction(downloadProgress)
  const downloadedMb =
    downloadProgress !== null ? downloadProgress.bytesDownloaded / (1024 * 1024) : 0
  const totalMb =
    downloadProgress !== null && downloadProgress.totalBytes > 0
      ? downloadProgress.totalBytes / (1024 * 1024)
      : 0

  const handleDownload = () => {
    if (!canDownload) return
    void downloadModel(DEFAULT_LOCAL_MODEL_URL, DEFAULT_LOCAL_MODEL_SHA256)
  }

  return (
    <View layout={{ gap: spacing.md }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
      >
        Ayuda local del asistente (Beta)
      </Text>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Ayuda sin conexión para entender cómo escribes tus gastos y categorías, sin inventar montos
        ni fechas.
      </Text>

      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        <Badge
          label={deviceProfile.supported ? 'Compatible' : 'No compatible'}
          tone={deviceProfile.supported ? 'primary' : 'warning'}
        />
        <Badge
          label={
            currentInstalled ? 'Ayuda instalada' : status.installed ? 'Instalado' : 'No instalado'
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
          ? `${formatRamGigabytes(deviceProfile.totalRamMb)} de RAM disponibles`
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
        label="Activar ayuda local"
        accessibilityLabel="Activar ayuda local del asistente"
      />
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Solo se usa en el Asistente al enviar cuando una frase no coincide con las reglas rápidas.
        Bandeja y Comprobantes funcionan siempre sin conexión, sin necesitar esto.
      </Text>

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
        La descarga puede tardar unos minutos. Después funciona completamente sin conexión.
      </Text>

      {__DEV__ ? (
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
      ) : null}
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

  // MainActivity does not set adjustResize, so the IME inset stays 0 here:
  // changing tab dismisses the keyboard explicitly instead.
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
  const { activeProfile, isBusiness, hasBothProfiles } = useProfileRegistry()
  const { switchProfile, enableAndSwitchProfile } = useProfileActions()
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

  const payday = paydaySetting(usePayCycle(), state.rules)

  const [editing, setEditing] = useState(false)
  const layout = useAdaptiveLayout()
  const split = layout.supportsColumns
  const compact = layout.headerMode === 'compact'
  const { gutter, menuWidth } = profileLayout(layout.contentWidth, split)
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
            name={isBusiness ? 'briefcase' : 'user'}
            layout={{ width: 26, height: 26 }}
            style={{ tintColor: colors.primary }}
          />
        </View>
        {editing ? (
          <TextField
            layout={{ flex: 1 }}
            value={profileName}
            placeholder={isBusiness ? 'Nombre de tu negocio' : 'Tu nombre o iniciales'}
            accessibilityLabel="Nombre visible opcional"
            syncFromProp={profileName === ''}
            onChangeText={setProfileName}
            inputRef={nameInputRef}
          />
        ) : (
          <View layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text
              {...typography.titleLg}
              color={colors.onSurface}
              numberOfLines={1}
              layout={{ flexShrink: 1 }}
            >
              {profileName || (isBusiness ? 'Mi negocio' : 'Tu perfil')}
            </Text>
            <Badge
              label={isBusiness ? 'Negocio' : 'Personal'}
              tone={isBusiness ? 'primary' : 'neutral'}
            />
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
  const assistantSettings = (
    <>
      <CloudAssistantSection />
      <LocalAssistantSection />
    </>
  )
  const tabContent =
    tab === 'preferencias' ? (
      <View key="preferencias" layout={{ gap: spacing.lg }}>
        <PreferenciasTab
          isBusiness={isBusiness}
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
          payday={payday}
          onOpenDiasPago={() =>
            payday.ruleId
              ? navigation.navigate('MovimientoFormSheet', { ruleId: payday.ruleId })
              : navigation.navigate('DiasPagoSheet')
          }
          showOverlay={Platform.OS === 'android'}
          overlayEnabled={overlayEnabled}
          overlaySubtitle={overlaySubtitle}
          overlayPermission={overlayPermission}
          onOverlayToggle={handleOverlayToggle}
          onOverlayGrantPermission={handleOverlayGrantPermission}
        />
      </View>
    ) : tab === 'captura' ? (
      <View key="captura" layout={{ gap: spacing.lg }}>
        {route.params?.assistantFirst ? assistantSettings : null}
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
        {route.params?.assistantFirst ? null : assistantSettings}
      </View>
    ) : (
      <PerfilTab
        key="perfil"
        activeProfile={activeProfile}
        hasBothProfiles={hasBothProfiles}
        onSwitchProfile={switchProfile}
        onEnableAndSwitchProfile={enableAndSwitchProfile}
        recoveryRawJson={recoveryRawJson}
        onOpenSaldoInicial={() => navigation.navigate('AjustarSaldoSheet')}
        onOpenRespaldo={() => navigation.navigate('RespaldoJsonSheet')}
      />
    )
  const bottomInset = Math.max(insets.bottom, 20) + keyboardInset + spacing.xl
  const contentPadding = {
    paddingTop: split ? insets.top + spacing.lg : spacing.lg,
    paddingLeft: spacing.pageMargin + (layout.adaptive && !split ? insets.left + gutter : 0),
    paddingRight: spacing.pageMargin + (layout.adaptive ? insets.right + gutter : 0),
    paddingBottom: bottomInset,
  }
  return (
    <View
      layout={{
        flex: 1,
        flexDirection: split ? 'row' : 'column',
      }}
      style={{ background: colors.canvas }}
    >
      {split ? (
        <>
          <ScrollView
            layout={{
              flex: 0,
              width: menuWidth + (layout.adaptive ? insets.left + gutter : 0),
              paddingLeft: layout.adaptive ? insets.left + gutter : 0,
            }}
            style={{ background: colors.primaryContainer }}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent
              layout={{ paddingBottom: insets.bottom + keyboardInset + spacing.lg }}
            >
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
          <ScrollView
            layout={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent layout={contentPadding}>{tabContent}</ScrollViewContent>
          </ScrollView>
        </>
      ) : (
        <ScrollView
          layout={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
        >
          <ScrollViewContent>
            {profile}
            <ConnectedSurface backdropColor={colors.primaryContainer}>
              <SegmentedControl<PerfilTabId>
                variant="tonal"
                options={TAB_OPTIONS}
                value={tab}
                onChange={handleTabChange}
                fullWidth
              />
            </ConnectedSurface>
            <View layout={contentPadding}>{tabContent}</View>
          </ScrollViewContent>
        </ScrollView>
      )}
    </View>
  )
}
