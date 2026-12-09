import { BackupFiles } from 'app-backupfiles'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Platform } from 'nitro-ui-core'
import { Appearance, Text, useColorScheme, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { describeBackupFileError } from './components/backupError'
import { AppKeyboardInsetProvider, Button, Card } from './components/ui'
import { formatSpanishDate } from './domain/format'
import { RootNavigator } from './navigation/RootNavigator'
import { clearChatHistory } from './state/chatHistory'
import { FinancialStoreProvider } from './state/FinancialStore'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
} from './state/financialSelectors'
import { HomeWidgetSync } from './state/HomeWidgetSync'
import { InboxProvider } from './state/InboxStore'
import { MessageInboxSync } from './state/MessageInboxSync'
import { clearMovementRegistry } from './state/movementRegistry'
import { ReceiptProvider, useReceipts } from './state/ReceiptStore'
import { RecurrenceProvider } from './state/RecurrenceStore'
import { SystemAssistantSync } from './state/SystemAssistantSync'
import { useTheme } from './theme/tokens'

export function ApplyTheme() {
  const preferences = useFinancialPreferences()
  const scheme = useColorScheme()
  const appliedMode = useRef(preferences.themeMode)

  // iOS applies the override from JavaScript, so it must run on every mount.
  useLayoutEffect(() => {
    if (Platform.OS !== 'ios') return
    Appearance.setColorScheme(preferences.themeMode)
  }, [preferences.themeMode])

  // Android applies the stored mode natively in MainActivity before the
  // Activity exists, so a cold start never recreates it. Only a mode the
  // native side did not see (a failed read or a user change) is applied here.
  useLayoutEffect(() => {
    if (Platform.OS !== 'android') return
    const mode = preferences.themeMode
    if (appliedMode.current === mode) {
      if (mode !== 'auto' && scheme !== mode) Appearance.setColorScheme(mode)
      return
    }
    appliedMode.current = mode
    Appearance.setColorScheme(mode)
  }, [preferences.themeMode, scheme])

  return null
}

function QuickAddDataSync() {
  const { reloadFromStorage } = useFinancialActions()
  const { colors, isDark } = useTheme()
  const overlay = useMemo(() => new QuickAddOverlay(), [])

  useEffect(() => {
    overlay.setOnMainAppResumed(() => reloadFromStorage())
    return () => overlay.clearOnMainAppResumed()
  }, [overlay, reloadFromStorage])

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
  const { exportBackup, importBackup, resetAllData } = useFinancialActions()
  const { clearAll: clearReceipts } = useReceipts()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [pendingImport, setPendingImport] = useState<string | undefined>()
  const calculationError = numericError ?? projectionError

  if (!futureStateDateISO && !calculationError) return <RootNavigator />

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
        setMessage('Archivo seleccionado. Confirma para reemplazar los datos actuales.')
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
        paddingHorizontal: spacing.pageMargin,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
      }}
      style={{ background: colors.background }}
    >
      <Card variant="warning" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
              if (result.ok) {
                clearChatHistory()
                clearReceipts()
                clearMovementRegistry()
              }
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
              clearChatHistory()
              clearReceipts()
              clearMovementRegistry()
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

export function App() {
  return (
    <FinancialStoreProvider>
      <RecurrenceProvider>
        <InboxProvider>
          <ReceiptProvider>
            <AppKeyboardInsetProvider>
              <ApplyTheme />
              <QuickAddDataSync />
              <QuickAddOverlaySync />
              <MessageInboxSync />
              <SystemAssistantSync />
              <HomeWidgetSync />
              <AppContent />
            </AppKeyboardInsetProvider>
          </ReceiptProvider>
        </InboxProvider>
      </RecurrenceProvider>
    </FinancialStoreProvider>
  )
}
