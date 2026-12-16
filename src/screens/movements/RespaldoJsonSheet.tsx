import { BackupFiles } from 'app-backupfiles'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { describeBackupFileError } from '../../components/backupError'
import {
  Button,
  Card,
  FormChapter,
  InlineNotice,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { exportBackupJson, importBackupJson } from '../../domain/backup'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
} from '../../state/financialSelectors'
import { useDataReplacement } from '../../state/useDataReplacement'
import { useTheme } from '../../theme/tokens'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'

type BackupProps = {
  navigation: StackNavigationProp<RootStackParamList, 'RespaldoJsonSheet'>
}

export function RespaldoJsonSheet({ navigation }: BackupProps) {
  // Replacing the data invalidates all draft sessions, including this open editor.
  const [session, setSession] = useState({ revision: 0, message: '' })
  return (
    <BackupEditor
      key={session.revision}
      navigation={navigation}
      initialMessage={session.message}
      onReplaced={(message) => setSession({ revision: session.revision + 1, message })}
    />
  )
}

function BackupEditor({
  navigation,
  initialMessage,
  onReplaced,
}: BackupProps & {
  initialMessage: string
  onReplaced: (message: string) => void
}) {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const { recoveryRawJson } = useFinancialFlags()
  const { importBackup, resetAllData } = useDataReplacement()
  const { colors, spacing, typography } = useTheme()
  const files = useRef<BackupFiles | null>(null)

  const [json, setJson] = useState('')
  const [message, setMessage] = useState(initialMessage)
  const [error, setError] = useState(false)
  const [confirmation, setConfirmation] = useState<'import' | 'manual' | 'reset' | null>(null)
  const [selected, setSelected] = useState('')
  const [edited, setEdited] = useState(false)
  const [section, setSection] = useState<'file' | 'manual' | 'recovery' | 'danger'>('file')
  const inputRef = useRef<TextInputRef | null>(null)
  const locked = useRef(false)
  const [showManualJson, setShowManualJson] = useState(false)
  const [busy, setBusy] = useState(false)
  const { recovery, clearDraft } = useSheetDraft(
    'manual-backup',
    { json: edited ? json : '' },
    (saved) => {
      setJson(saved.json)
      setEdited(true)
      setSection('manual')
      setShowManualJson(true)
      setMessage('')
      setConfirmation(null)
    },
    edited,
  )
  const cancelConfirmation = useCallback(() => {
    if (!locked.current) setConfirmation(null)
  }, [])
  const back = busy || confirmation ? cancelConfirmation : undefined
  const close = useSheetBack(navigation, back, back)

  const startFileAction = (source: 'file' | 'recovery') => {
    if (locked.current) return false
    locked.current = true
    inputRef.current?.blur()
    setMessage('')
    setSection(source)
    setBusy(true)
    setConfirmation(null)
    return true
  }

  const getFiles = () => {
    if (files.current === null) files.current = new BackupFiles()
    return files.current
  }

  const exportFile = async () => {
    if (!startFileAction('file')) return
    try {
      const saved = await getFiles().exportJson(exportBackupJson(state, preferences))
      setError(false)
      setMessage(saved ? 'Archivo de respaldo guardado.' : 'Exportación cancelada.')
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'write'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const selectFile = async () => {
    if (!startFileAction('file')) return
    setSelected('')
    try {
      const content = await getFiles().importJson()
      if (content === '') {
        setError(false)
        setMessage('Selección cancelada o archivo vacío.')
        return
      }
      const parsed = importBackupJson(content)
      if (!parsed.ok) {
        setError(true)
        setMessage(parsed.error)
        return
      }
      setSelected(content)
      setError(false)
      setMessage('El archivo está listo para restaurar.')
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'read'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const rescueFile = async () => {
    if (recoveryRawJson === undefined) return
    if (!startFileAction('recovery')) return
    try {
      const saved = await getFiles().exportJson(recoveryRawJson)
      setError(false)
      setMessage(
        saved
          ? 'Archivo original de recuperación guardado sin cambios.'
          : 'Exportación de recuperación cancelada.',
      )
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'write'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const generate = () => {
    setSection('manual')
    const output = exportBackupJson(state, preferences)
    setShowManualJson(true)
    setJson(output)
    setError(false)
    setMessage('Selecciona y copia todo el texto para guardarlo fuera de la aplicación.')
    setConfirmation(null)
  }

  const run = (action: 'import' | 'manual' | 'reset') => {
    if (locked.current) return
    const importing = action === 'import' || action === 'manual'
    const content = action === 'manual' ? json : selected
    setSection(action === 'manual' ? 'manual' : action === 'import' ? 'file' : 'danger')
    const parsed = importing ? importBackupJson(content) : undefined
    if (parsed && !parsed.ok) {
      hapticNotification('error')
      setError(true)
      setMessage(parsed.error)
      setConfirmation(null)
      return
    }
    if (confirmation !== action) {
      hapticNotification('warning')
      setConfirmation(action)
      setError(false)
      setMessage('')
      return
    }
    if (parsed) {
      const result = importBackup(content)
      if (!result.ok) {
        hapticNotification('error')
        setError(true)
        setMessage(result.error)
        setConfirmation(null)
        return
      }
    } else {
      resetAllData()
    }
    clearDraft()
    onReplaced(importing ? 'Respaldo restaurado correctamente.' : 'Datos reiniciados.')
    hapticNotification('success')
  }

  const success =
    !error &&
    (message === 'Respaldo restaurado correctamente.' ||
      message === 'Datos reiniciados.' ||
      message === 'Archivo de respaldo guardado.' ||
      message === 'Archivo original de recuperación guardado sin cambios.' ||
      message === 'El archivo está listo para restaurar.')
  const feedback = message ? (
    <InlineNotice message={message} tone={error ? 'error' : success ? 'success' : 'neutral'} />
  ) : null
  const confirmPanel = confirmation ? (
    <View layout={{ gap: spacing.sm }}>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {confirmation === 'reset'
          ? '¿Borrar todos tus datos, incluidas las conversaciones, los comprobantes y los archivos, y volver al inicio?'
          : '¿Restaurar este respaldo? Se reemplazarán tus datos y se borrarán tus conversaciones y comprobantes.'}
      </Text>
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Cancelar"
          variant="secondary"
          layout={{ flex: 1 }}
          disabled={busy}
          onPress={() => setConfirmation(null)}
        />
        <Button
          title="Confirmar"
          variant="destructive"
          layout={{ flex: 1 }}
          disabled={busy}
          onPress={() => run(confirmation)}
        />
      </View>
    </View>
  ) : null

  return (
    <SheetFormLayout
      recovery={busy || confirmation ? null : recovery}
      title="Respaldo y datos"
      onClose={close}
      footer={
        <Button title="Cerrar" disabled={busy} variant="secondary" fullWidth onPress={close} />
      }
    >
      <View layout={{ gap: spacing.lg }} isUserInteractionEnabled={!busy}>
        {recoveryRawJson !== undefined ? (
          <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onWarningContainer}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              No se pudo leer la copia original. Guárdala antes de reiniciar los datos.
            </Text>
            <Button
              title="Guardar archivo de recuperación"
              variant="secondary"
              fullWidth
              disabled={busy}
              onPress={() => {
                void rescueFile()
              }}
            />
            <Button
              title="Mostrar recuperación para copiar"
              variant="secondary"
              fullWidth
              disabled={busy || edited}
              onPress={() => {
                setSection('manual')
                setShowManualJson(true)
                setJson(recoveryRawJson)
                setConfirmation(null)
                setError(false)
                setMessage('Selecciona y copia el texto original sin modificar.')
              }}
            />
            {section === 'recovery' ? feedback : null}
          </Card>
        ) : null}

        <FormChapter title="Archivo" />
        <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Para restaurar, elige un respaldo de hasta 10 MB.
          </Text>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            La copia incluye tus números de cuenta. Si cambias de teléfono, vuelve a adjuntar los
            QR.
          </Text>
          <Button
            title="Guardar respaldo"
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => {
              void exportFile()
            }}
          />
          <Button
            title="Elegir archivo"
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => {
              void selectFile()
            }}
          />
          {confirmation === 'import' ? (
            confirmPanel
          ) : selected ? (
            <Button
              title="Restaurar respaldo"
              variant="primary"
              fullWidth
              disabled={busy}
              onPress={() => run('import')}
            />
          ) : null}
          {section === 'file' ? feedback : null}
        </Card>

        <View layout={{ gap: spacing.sm }}>
          <Button
            title={showManualJson ? 'Ocultar respaldo en texto' : 'Copiar o pegar respaldo'}
            disabled={busy}
            variant="subtle"
            fullWidth
            onPress={() => {
              setShowManualJson((prev) => !prev)
              setConfirmation(null)
            }}
          />

          {showManualJson ? (
            <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <TextField
                label="Texto del respaldo (JSON)"
                inputRef={inputRef}
                syncFromProp
                value={json}
                multiline
                minHeight={180}
                placeholder="Pega aquí el respaldo"
                onChangeText={(nextText) => {
                  setEdited(nextText.trim().length > 0)
                  if (section === 'manual') setMessage('')
                  setJson(nextText)
                  setConfirmation(null)
                }}
              />
              {edited ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  Importa o borra el texto para generar un nuevo respaldo.
                </Text>
              ) : null}
              <Button
                title="Generar texto para copiar"
                variant="secondary"
                fullWidth
                disabled={busy || edited}
                onPress={generate}
              />
              {confirmation === 'manual' ? (
                confirmPanel
              ) : (
                <Button
                  title="Restaurar desde el texto"
                  variant="primary"
                  fullWidth
                  disabled={busy || json.trim() === ''}
                  onPress={() => run('manual')}
                />
              )}
              {section === 'manual' ? feedback : null}
            </Card>
          ) : null}
        </View>

        <Button
          title="Ver ejemplo sin cambiar mis datos"
          variant="ghost"
          disabled={busy || !!confirmation}
          onPress={() => navigation.navigate('EjemploSheet')}
        />
        <FormChapter title="Reiniciar" />
        <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
          {confirmation === 'reset' ? (
            confirmPanel
          ) : (
            <Button
              title="Reiniciar todos los datos"
              variant="destructive"
              fullWidth
              disabled={busy}
              onPress={() => run('reset')}
            />
          )}
          {section === 'danger' ? feedback : null}
        </Card>
      </View>
    </SheetFormLayout>
  )
}
