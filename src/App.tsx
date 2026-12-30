import { BackupFiles } from 'app-backupfiles'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Platform } from 'nitro-ui-core'
import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, useMemo, useState } from 'react'
import { describeBackupFileError } from './components/backupError'
import { AppKeyboardInsetProvider, Button, Card } from './components/ui'
import { AdaptiveLayoutProvider } from './components/ui/Adaptive'
import { formatSpanishDate } from './domain/format'
import { RootNavigator } from './navigation/RootNavigator'
import { CloudAssistantProvider } from './state/CloudAssistantStore'
import { FinancialStoreProvider } from './state/FinancialStore'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
} from './state/financialSelectors'
import { HomeWidgetSync } from './state/HomeWidgetSync'
import { InboxProvider } from './state/InboxStore'
import { LiveActivitySync } from './state/LiveActivitySync'
import { LocalModelProvider } from './state/LocalModelStore'
import { MessageInboxSync } from './state/MessageInboxSync'
import { MotoWidgetSync } from './state/MotoWidgetSync'
import { ProfileStoreProvider, useActiveProfileId, useProfileActions } from './state/ProfileStore'
import { ReceiptProvider } from './state/ReceiptStore'
import { RecurrenceProvider } from './state/RecurrenceStore'
import { SystemAssistantSync } from './state/SystemAssistantSync'
import { useDataReplacement } from './state/useDataReplacement'
import { createMMKVStore } from './storage/kv'
import { createProfileScopedStore, DEFAULT_PROFILE_KNOWN_KEYS } from './storage/profileRepository'
import { RECURRENCE_KEY } from './storage/recurrenceRepository'
import { ApplyTheme } from './theme/ApplyTheme'
import { ThemeProfileProvider, useTheme } from './theme/tokens'

export { ApplyTheme } from './theme/ApplyTheme'

function QuickAddDataSync() {
  const { reloadFromStorage } = useFinancialActions()
  const { reloadProfileRegistry } = useProfileActions()
  const { colors, isDark } = useTheme()
  const overlay = useMemo(() => new QuickAddOverlay(), [])

  useEffect(() => {
    overlay.setOnMainAppResumed(() => {
      reloadProfileRegistry()
      reloadFromStorage()
    })
    return () => overlay.clearOnMainAppResumed()
  }, [overlay, reloadFromStorage, reloadProfileRegistry])

  useEffect(() => {
    overlay.setBubbleTheme(isDark, colors.primary, colors.onPrimary)
  }, [colors.onPrimary, colors.primary, isDark, overlay])

  return null
}

function QuickAddOverlaySync() {
  const preferences = useFinancialPreferences()
  const { setQuickAddOverlayEnabled } = useFinancialActions()
  const overlay = useMemo(() => new QuickAddOverlay(), [])

  useEffect(() => {
    if (Platform.OS !== 'android') return
    if (!preferences.quickAddOverlayEnabled) {
      overlay.stopOverlay()
      return
    }
    if (!overlay.canDrawOverlays()) {
      // The user revoked the system permission; keep the setting honest.
      overlay.stopOverlay()
      setQuickAddOverlayEnabled(false)
    }
  }, [preferences.quickAddOverlayEnabled, overlay, setQuickAddOverlayEnabled])

  return null
}

function AppContent() {
  const { futureStateDateISO, numericError, projectionError } = useFinancialFlags()
  if (!futureStateDateISO && !numericError && !projectionError) return <RootNavigator />
  return <RecoveryScreen />
}

function RecoveryScreen() {
  const { futureStateDateISO, numericError, projectionError } = useFinancialFlags()
  const { exportBackup } = useFinancialActions()
  const { importBackup, resetAllData } = useDataReplacement()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingImport, setPendingImport] = useState<string | undefined>()
  const calculationError = numericError ?? projectionError

  const saveBackup = async () => {
    setBusy(true)
    try {
      const saved = await new BackupFiles().exportJson(exportBackup())
      setMessage(saved ? 'Respaldo guardado.' : 'Guardado cancelado.')
    } catch (error) {
      setMessage(describeBackupFileError(error, 'write'))
    } finally {
      setBusy(false)
    }
  }
  const chooseBackup = async () => {
    setBusy(true)
    try {
      const raw = await new BackupFiles().importJson()
      if (raw) {
        setPendingImport(raw)
        setConfirmReset(false)
        setMessage(
          'Al restaurar se reemplazarán tus datos y se borrarán las conversaciones y los comprobantes.',
        )
      } else setMessage('Selección cancelada.')
    } catch (error) {
      setMessage(describeBackupFileError(error, 'read'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View
      layout={{
        flex: 1,
        justifyContent: 'center',
        paddingLeft: Math.max(insets.left, spacing.pageMargin),
        paddingRight: Math.max(insets.right, spacing.pageMargin),
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
      }}
      style={{ background: colors.background }}
    >
      <Card
        variant="warning"
        padding={spacing.lg}
        layout={{ gap: spacing.md, alignSelf: 'center', width: '100%', maxWidth: 560 }}
      >
        <Text
          color={colors.onSurface}
          fontSize={typography.titleLg.fontSize}
          lineHeight={typography.titleLg.lineHeight}
          fontWeight={typography.titleLg.fontWeight}
        >
          {calculationError ? 'No se puede calcular el saldo' : 'Revisa la fecha del dispositivo'}
        </Text>
        <Text
          color={colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          fontWeight={typography.bodyMd.fontWeight}
          lineHeight={typography.bodyMd.lineHeight}
        >
          {calculationError
            ? `${calculationError} Tus datos anteriores se conservan. Guarda un respaldo antes de reiniciar; después podrás restaurar una copia válida.`
            : `Los datos guardados llegan hasta ${formatSpanishDate(futureStateDateISO!, 'medium')}. Corrige la fecha y hora del dispositivo para continuar sin alterar los saldos. Puedes guardar un respaldo mientras tanto.`}
        </Text>
        <Button
          title="Guardar respaldo JSON"
          variant="secondary"
          fullWidth
          disabled={busy}
          onPress={saveBackup}
        />
        {calculationError ? (
          <Button
            title={pendingImport ? 'Confirmar restauración' : 'Seleccionar respaldo'}
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => {
              if (!pendingImport) {
                void chooseBackup()
                return
              }
              const result = importBackup(pendingImport)
              setPendingImport(undefined)
              setMessage(result.ok ? 'Respaldo restaurado.' : result.error)
            }}
          />
        ) : null}
        {calculationError ? (
          <Button
            title={confirmReset ? 'Confirmar reinicio total' : 'Reiniciar datos'}
            variant="destructive"
            fullWidth
            disabled={busy}
            onPress={() => {
              if (!confirmReset) {
                setConfirmReset(true)
                setPendingImport(undefined)
                return
              }
              resetAllData()
              setConfirmReset(false)
            }}
          />
        ) : null}
        {message ? (
          <Text
            color={colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {message}
          </Text>
        ) : null}
      </Card>
    </View>
  )
}

function ProfileScopedApp({ mainStore }: { mainStore: ReturnType<typeof createMMKVStore> }) {
  const activeProfile = useActiveProfileId()

  const recurrenceBaseStore = useMemo(() => createMMKVStore('sanquincena.recurrence'), [])

  const financialStore = useMemo(
    () => createProfileScopedStore(mainStore, activeProfile, DEFAULT_PROFILE_KNOWN_KEYS),
    [mainStore, activeProfile],
  )
  const recurrenceStore = useMemo(
    () => createProfileScopedStore(recurrenceBaseStore, activeProfile, [RECURRENCE_KEY]),
    [recurrenceBaseStore, activeProfile],
  )

  return (
    <ThemeProfileProvider profile={activeProfile}>
      <FinancialStoreProvider key={activeProfile} store={financialStore}>
        <RecurrenceProvider key={activeProfile} store={recurrenceStore}>
          <CloudAssistantProvider>
            <LocalModelProvider>
              <InboxProvider>
                <ReceiptProvider>
                  <AppKeyboardInsetProvider>
                    <ApplyTheme />
                    <QuickAddDataSync />
                    <QuickAddOverlaySync />
                    <MessageInboxSync />
                    <SystemAssistantSync />
                    <HomeWidgetSync />
                    <MotoWidgetSync />
                    <LiveActivitySync />
                    <AdaptiveLayoutProvider>
                      <AppContent />
                    </AdaptiveLayoutProvider>
                  </AppKeyboardInsetProvider>
                </ReceiptProvider>
              </InboxProvider>
            </LocalModelProvider>
          </CloudAssistantProvider>
        </RecurrenceProvider>
      </FinancialStoreProvider>
    </ThemeProfileProvider>
  )
}

export function App() {
  const mainStore = useMemo(() => createMMKVStore('sanquincena.main'), [])
  return (
    <ProfileStoreProvider store={mainStore}>
      <ProfileScopedApp mainStore={mainStore} />
    </ProfileStoreProvider>
  )
}
