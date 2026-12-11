import { BackupFiles } from 'app-backupfiles'
import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { describeBackupFileError } from '../../components/backupError'
import { Button, Card, SheetFormLayout, TextField } from '../../components/ui'
import { exportBackupJson, importBackupJson } from '../../domain/backup'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
} from '../../state/financialSelectors'
import { clearMovementRegistry } from '../../state/movementRegistry'
import { clearPocketQrFiles, deletePocketQrFile } from '../../state/pocketQrFiles'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'

export function RespaldoJsonSheet({
  navigation,
}: {
  navigation: StackNavigationProp<RootStackParamList, 'RespaldoJsonSheet'>
}) {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const { recoveryRawJson } = useFinancialFlags()
  const { importBackup, resetAllData, loadSampleData } = useFinancialActions()
  const { clearAll: clearReceipts } = useReceipts()
  const { colors, spacing, typography } = useTheme()
  const files = useRef<BackupFiles | null>(null)

  const [json, setJson] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [confirmation, setConfirmation] = useState<'import' | 'reset' | 'sample' | null>(null)
  const [showManualJson, setShowManualJson] = useState(false)
  const [busy, setBusy] = useState(false)

  const getFiles = () => {
    if (files.current === null) files.current = new BackupFiles()
    return files.current
  }

  const exportFile = async () => {
    setBusy(true)
    setConfirmation(null)
    try {
      const saved = await getFiles().exportJson(exportBackupJson(state, preferences))
      setError(false)
      setMessage(saved ? 'Archivo de respaldo guardado.' : 'Exportación cancelada.')
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'write'))
    } finally {
      setBusy(false)
    }
  }

  const selectFile = async () => {
    setBusy(true)
    setConfirmation(null)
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
      setJson(content)
      setError(false)
      setMessage('Archivo válido listo. Pulsa "Importar respaldo" para restaurarlo.')
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'read'))
    } finally {
      setBusy(false)
    }
  }

  const rescueFile = async () => {
    if (recoveryRawJson === undefined) return
    setBusy(true)
    setConfirmation(null)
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
      setBusy(false)
    }
  }

  const generate = () => {
    const output = exportBackupJson(state, preferences)
    setShowManualJson(true)
    setJson(output)
    setError(false)
    setMessage('Selecciona y copia todo el texto para guardarlo fuera de la aplicación.')
    setConfirmation(null)
  }

  const run = (action: 'import' | 'reset' | 'sample') => {
    if (action === 'import') {
      const valid = importBackupJson(json)
      if (!valid.ok) {
        setError(true)
        setMessage(valid.error)
        setConfirmation(null)
        return
      }
    }
    if (confirmation !== action) {
      setConfirmation(action)
      setError(false)
      setMessage('Esta acción reemplazará los datos actuales. Confirma para continuar.')
      return
    }
    if (action === 'import') {
      const replacedQrNames = state.pockets.flatMap((pocket) =>
        pocket.qrFileName ? [pocket.qrFileName] : [],
      )
      const result = importBackup(json)
      if (!result.ok) {
        setError(true)
        setMessage(result.error)
        setConfirmation(null)
        return
      }
      clearReceipts()
      clearMovementRegistry()
      // Keep QR files the restored state references (they still resolve on
      // this device); sweep the ones only the replaced state pointed to.
      const parsed = importBackupJson(json)
      if (parsed.ok) {
        const keptQrNames = new Set([
          ...parsed.state.pockets.flatMap((pocket) =>
            pocket.qrFileName ? [pocket.qrFileName] : [],
          ),
          // Moto photos share the same native store; keep referenced ones.
          ...(parsed.state.vehicles ?? []).flatMap((vehicle) =>
            vehicle.photoFileName ? [vehicle.photoFileName] : [],
          ),
        ])
        for (const fileName of replacedQrNames) {
          if (!keptQrNames.has(fileName)) void deletePocketQrFile(fileName)
        }
      }
    } else if (action === 'reset') {
      resetAllData()
      clearReceipts()
      clearMovementRegistry()
      void clearPocketQrFiles()
    } else {
      loadSampleData()
      clearReceipts()
      clearMovementRegistry()
      void clearPocketQrFiles()
    }
    setConfirmation(null)
    setError(false)
    setMessage(
      action === 'import'
        ? 'Respaldo restaurado correctamente.'
        : action === 'reset'
          ? 'Datos reiniciados.'
          : 'Datos de ejemplo cargados.',
    )
  }

  return (
    <SheetFormLayout
      title="Respaldo y datos"
      subtitle="Exporta, restaura o reinicia tu información local."
      onClose={() => navigation.goBack()}
    >
      {recoveryRawJson !== undefined ? (
        <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            Se conservó una copia original que la aplicación no pudo leer. Guárdala para recuperarla
            antes de reiniciar los datos.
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
            disabled={busy}
            onPress={() => {
              setShowManualJson(true)
              setJson(recoveryRawJson)
              setConfirmation(null)
              setError(false)
              setMessage('Selecciona y copia el texto original sin modificar.')
            }}
          />
        </Card>
      ) : null}

      <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
        >
          Guarda un archivo JSON o selecciona uno para restaurarlo (máximo 10 MB, codificación
          UTF-8).
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          El respaldo incluye los números de cuenta guardados en cada bolsillo, pero no las imágenes
          QR: tras restaurar en otro dispositivo deberás adjuntarlas de nuevo.
        </Text>
        <Button
          title="Guardar archivo JSON"
          variant="secondary"
          fullWidth
          disabled={busy}
          onPress={() => {
            void exportFile()
          }}
        />
        <Button
          title="Seleccionar archivo JSON"
          variant="secondary"
          fullWidth
          disabled={busy}
          onPress={() => {
            void selectFile()
          }}
        />
        {json.trim() !== '' && !showManualJson ? (
          <Button
            title="Importar respaldo seleccionado"
            variant="primary"
            fullWidth
            disabled={busy}
            onPress={() => run('import')}
          />
        ) : null}
      </Card>

      {message ? (
        <Card variant={error ? 'warning' : 'low'} padding={spacing.md}>
          <Text
            color={error ? colors.error : colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {message}
          </Text>
        </Card>
      ) : null}

      <View layout={{ gap: spacing.sm }}>
        <Button
          title={showManualJson ? 'Ocultar texto JSON manual' : 'Texto JSON manual (avanzado)'}
          variant="subtle"
          fullWidth
          onPress={() => setShowManualJson((prev) => !prev)}
        />

        {showManualJson ? (
          <View layout={{ gap: spacing.sm }}>
            <TextField
              label="JSON del respaldo"
              value={json}
              multiline
              minHeight={180}
              placeholder="Pega aquí el contenido JSON del respaldo"
              onChangeText={(nextText) => {
                setJson(nextText)
                setConfirmation(null)
              }}
            />
            <Button
              title="Generar JSON para copiar"
              variant="secondary"
              fullWidth
              disabled={busy}
              onPress={generate}
            />
            <Button
              title="Importar JSON"
              variant="primary"
              fullWidth
              disabled={busy || json.trim() === ''}
              onPress={() => run('import')}
            />
          </View>
        ) : null}
      </View>

      <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
        {confirmation ? (
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {confirmation === 'import'
                ? '¿Restaurar este respaldo y reemplazar todos los datos actuales?'
                : confirmation === 'sample'
                  ? '¿Reemplazar tu estado actual con los datos genéricos de ejemplo?'
                  : '¿Borrar todos los datos y volver al inicio guiado?'}
            </Text>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Cancelar"
                variant="secondary"
                layout={{ flex: 1 }}
                disabled={busy}
                onPress={() => {
                  setConfirmation(null)
                  setMessage('')
                }}
              />
              <Button
                title={
                  confirmation === 'import'
                    ? 'Confirmar restauración'
                    : confirmation === 'sample'
                      ? 'Confirmar ejemplo'
                      : 'Confirmar reinicio'
                }
                variant={confirmation === 'reset' ? 'destructive' : 'primary'}
                layout={{ flex: 1 }}
                disabled={busy}
                onPress={() => run(confirmation)}
              />
            </View>
          </View>
        ) : (
          <>
            <Button
              title="Cargar datos de ejemplo"
              variant="tonal"
              fullWidth
              disabled={busy}
              onPress={() => run('sample')}
            />
            <Button
              title="Reiniciar todos los datos"
              variant="destructive"
              fullWidth
              disabled={busy}
              onPress={() => run('reset')}
            />
          </>
        )}
      </Card>
    </SheetFormLayout>
  )
}
