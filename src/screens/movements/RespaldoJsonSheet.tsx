import { BackupFiles } from 'app-backupfiles'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { describeBackupFileError } from '../../components/backupError'
import {
  Button,
  Card,
  FormChapter,
  InlineNotice,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { exportBackupJson, importBackupJson } from '../../domain/backup'
import { type CsvExportFilter, exportMovementsCsv } from '../../domain/csvExport'
import { addDaysISO } from '../../domain/format'
import {
  exportMultiProfileBackupJson,
  importMultiProfileBackupJson,
  isMultiProfileBackupJson,
} from '../../domain/multiProfileBackup'
import { enableProfile, type ProfileId } from '../../domain/profiles'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import {
  useFinancialFlags,
  useFinancialPreferences,
  useFinancialState,
  useProfileName,
  useTodayISO,
} from '../../state/financialSelectors'
import {
  notifyProfileNameChanged,
  useProfileActions,
  useProfileBaseStore,
  useProfileRegistry,
} from '../../state/ProfileStore'
import { exportTransferMemory } from '../../state/transferMemory'
import { useDataReplacement } from '../../state/useDataReplacement'
import { FinancialWriteConflict } from '../../storage/financialSession'
import { createMMKVStore } from '../../storage/kv'
import {
  createProfileScopedStore,
  loadProfileRegistry,
  saveProfileRegistry,
} from '../../storage/profileRepository'
import {
  loadRecurrenceDocument,
  RECURRENCE_KEY,
  saveRecurrenceDocument,
} from '../../storage/recurrenceRepository'
import {
  loadFinancialState,
  loadPreferences,
  loadProfileName,
  saveFinancialState,
  savePreferences,
  saveProfileName,
} from '../../storage/repository'
import { useTheme } from '../../theme/tokens'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'

type BackupProps = {
  navigation: StackNavigationProp<RootStackParamList, 'RespaldoJsonSheet'>
}

type CsvScope = 'year' | '90d' | 'all'
type BackupScope = 'both' | 'current'

const BACKUP_SCOPE_OPTIONS: ReadonlyArray<SegmentedOption<BackupScope>> = [
  { value: 'both', label: 'Personal y Negocio' },
  { value: 'current', label: 'Solo este perfil' },
]

const CSV_SCOPE_OPTIONS: ReadonlyArray<SegmentedOption<CsvScope>> = [
  { value: 'year', label: 'Este año' },
  { value: '90d', label: '90 días' },
  { value: 'all', label: 'Todo' },
]

function csvFilterForScope(scope: CsvScope, todayISO: string): CsvExportFilter | undefined {
  if (scope === 'all') return undefined
  if (scope === '90d') return { fromISO: addDaysISO(todayISO, -89), toISO: todayISO }
  const year = Number(todayISO.slice(0, 4))
  return Number.isFinite(year) ? { year } : undefined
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
  const { activeProfile, hasBothProfiles } = useProfileRegistry()
  const baseStore = useProfileBaseStore()
  const { reloadProfileRegistry, switchProfile } = useProfileActions()
  const preferences = useFinancialPreferences()
  const profileName = useProfileName()
  const todayISO = useTodayISO()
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
  const [section, setSection] = useState<'file' | 'csv' | 'manual' | 'recovery' | 'danger'>('file')
  const [backupScope, setBackupScope] = useState<BackupScope>('both')
  const [csvScope, setCsvScope] = useState<CsvScope>('year')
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

  const startFileAction = (source: 'file' | 'csv' | 'recovery') => {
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

  const exportCsvFile = async () => {
    if (locked.current) return
    const result = exportMovementsCsv(state, todayISO, csvFilterForScope(csvScope, todayISO))
    if (result.rowCount === 0) {
      setSection('csv')
      setError(false)
      setConfirmation(null)
      setMessage('No hay movimientos en ese periodo para exportar.')
      return
    }
    if (!startFileAction('csv')) return
    try {
      const backupFiles = getFiles()
      if (typeof backupFiles.exportCsv !== 'function') {
        setError(true)
        setMessage('Actualiza la app para guardar archivos CSV.')
        return
      }
      const saved = await backupFiles.exportCsv(result.csv, result.suggestedFileName)
      const countLabel = result.rowCount === 1 ? '1 movimiento' : `${result.rowCount} movimientos`
      setError(false)
      setMessage(saved ? `Archivo CSV guardado (${countLabel}).` : 'Exportación CSV cancelada.')
    } catch (cause) {
      setError(true)
      setMessage(describeBackupFileError(cause, 'write'))
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const readRecurrenceFor = (profileId: ProfileId) => {
    try {
      return loadRecurrenceDocument(
        createProfileScopedStore(createMMKVStore('sanquincena.recurrence'), profileId, [
          RECURRENCE_KEY,
        ]),
      )
    } catch {
      return undefined
    }
  }

  const buildBackupPayload = () => {
    const recurrence = readRecurrenceFor(activeProfile)
    const transferMemory = exportTransferMemory()
    const currentExtras = {
      ...(profileName !== '' ? { profileName } : {}),
      ...(recurrence !== undefined ? { recurrence } : {}),
      ...(transferMemory.length > 0 ? { transferMemory } : {}),
    }

    if (backupScope === 'both' && hasBothProfiles && baseStore) {
      const otherProfile: ProfileId = activeProfile === 'personal' ? 'business' : 'personal'
      const otherScoped = createProfileScopedStore(baseStore, otherProfile)
      const otherState = loadFinancialState(otherScoped, todayISO)
      const otherPrefs = loadPreferences(otherScoped)
      const otherName = loadProfileName(otherScoped)
      const otherRecurrence = readRecurrenceFor(otherProfile)
      return exportMultiProfileBackupJson({
        activeProfile,
        profiles: {
          [activeProfile]: {
            state,
            preferences,
            extras: currentExtras,
          },
          [otherProfile]: {
            state: otherState,
            preferences: otherPrefs,
            extras: {
              ...(otherName !== '' ? { profileName: otherName } : {}),
              ...(otherRecurrence !== undefined ? { recurrence: otherRecurrence } : {}),
            },
          },
        },
      })
    }

    return exportBackupJson(state, preferences, currentExtras)
  }

  const validateBackupContent = (content: string) =>
    isMultiProfileBackupJson(content)
      ? importMultiProfileBackupJson(content)
      : importBackupJson(content)

  const exportFile = async () => {
    if (!startFileAction('file')) return
    try {
      const saved = await getFiles().exportJson(buildBackupPayload())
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
      const parsed = validateBackupContent(content)
      if (!parsed.ok) {
        setError(true)
        setMessage(parsed.error)
        return
      }
      setSelected(content)
      setError(false)
      setMessage(
        isMultiProfileBackupJson(content)
          ? 'El respaldo unificado (Personal y Negocio) está listo para restaurar.'
          : 'El archivo está listo para restaurar.',
      )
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
    const output = buildBackupPayload()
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
    const isBundle = importing && isMultiProfileBackupJson(content)
    const parsedBundle = isBundle ? importMultiProfileBackupJson(content) : undefined
    const parsed = importing && !isBundle ? importBackupJson(content) : undefined
    if (parsedBundle && !parsedBundle.ok) {
      hapticNotification('error')
      setError(true)
      setMessage(parsedBundle.error)
      setConfirmation(null)
      return
    }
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
    if (parsedBundle?.ok) {
      if (!baseStore) {
        hapticNotification('error')
        setError(true)
        setMessage('No se pudo acceder al almacenamiento de perfiles.')
        setConfirmation(null)
        return
      }
      const recurrenceBase = createMMKVStore('sanquincena.recurrence')
      for (const pid of parsedBundle.profileIds) {
        if (pid === activeProfile) continue
        const entry = parsedBundle.profiles[pid]
        if (!entry) continue
        const scoped = createProfileScopedStore(baseStore, pid)
        saveFinancialState(scoped, entry.parsed.state)
        if (entry.parsed.preferences !== undefined) {
          savePreferences(scoped, entry.parsed.preferences)
        }
        if (entry.parsed.profileName !== undefined) {
          saveProfileName(scoped, entry.parsed.profileName)
        }
        if (entry.parsed.recurrence !== undefined) {
          saveRecurrenceDocument(
            createProfileScopedStore(recurrenceBase, pid, [RECURRENCE_KEY]),
            entry.parsed.recurrence,
          )
        }
      }
      let nextRegistry = loadProfileRegistry(baseStore)
      for (const pid of parsedBundle.profileIds) {
        nextRegistry = enableProfile(nextRegistry, pid, false)
      }
      saveProfileRegistry(baseStore, nextRegistry)
      reloadProfileRegistry()

      const currentEntry = parsedBundle.profiles[activeProfile]
      if (currentEntry) {
        const result = importBackup(currentEntry.rawJson)
        if (!result.ok) {
          hapticNotification('error')
          setError(true)
          setMessage(result.error)
          setConfirmation(null)
          return
        }
      } else {
        switchProfile(parsedBundle.activeProfile)
      }
      notifyProfileNameChanged()
    } else if (parsed) {
      const result = importBackup(content)
      if (!result.ok) {
        hapticNotification('error')
        setError(true)
        setMessage(result.error)
        setConfirmation(null)
        return
      }
    } else {
      try {
        resetAllData()
      } catch (error) {
        if (!(error instanceof FinancialWriteConflict)) throw error
        hapticNotification('error')
        setError(true)
        setMessage(error.message)
        setConfirmation(null)
        return
      }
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
      message === 'El archivo está listo para restaurar.' ||
      message === 'El respaldo unificado (Personal y Negocio) está listo para restaurar.' ||
      message.startsWith('Archivo CSV guardado ('))
  const confirmContent = confirmation === 'manual' ? json : selected
  const confirmingMultiProfile =
    (confirmation === 'import' || confirmation === 'manual') &&
    isMultiProfileBackupJson(confirmContent)
  const feedback = message ? (
    <InlineNotice message={message} tone={error ? 'error' : success ? 'success' : 'neutral'} />
  ) : null
  const confirmPanel = confirmation ? (
    <View layout={{ gap: spacing.sm }}>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {confirmation === 'reset'
          ? '¿Borrar todos tus datos, incluidas las conversaciones, los comprobantes y los archivos, y volver al inicio?'
          : confirmingMultiProfile
            ? '¿Restaurar este respaldo unificado? Se reemplazarán los datos financieros de ambos perfiles (Personal y Negocio) y se limpiarán las conversaciones y cachés locales.'
            : '¿Restaurar este respaldo? Se reemplazarán tus datos financieros y se borrarán tus conversaciones, comprobantes y mensajes de la bandeja. También se restablecerán los ajustes de captura.'}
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
            El JSON incluye tus datos financieros, preferencias y, cuando están disponibles, tu
            nombre, decisiones de recurrencia y memoria de transferencias. Puede contener números de
            cuenta; guárdalo en un lugar seguro.
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            No incluye conversaciones, mensajes ni ajustes de captura de la bandeja, comprobantes,
            imágenes de QR ni archivos de documentos del vehículo. Los datos financieros pueden
            conservar referencias a archivos, pero el JSON no contiene esos archivos.
          </Text>
          {hasBothProfiles ? (
            <SegmentedControl<BackupScope>
              options={BACKUP_SCOPE_OPTIONS}
              value={backupScope}
              onChange={setBackupScope}
              variant="tonal"
              fullWidth
            />
          ) : null}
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

        <FormChapter title="Exportar movimientos (CSV)" />
        <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            Descarga tus movimientos en formato compatible con hojas de cálculo (UTF-8). El CSV no
            sirve para restaurar un respaldo.
          </Text>
          <SegmentedControl<CsvScope>
            options={CSV_SCOPE_OPTIONS}
            value={csvScope}
            onChange={setCsvScope}
            variant="tonal"
            fullWidth
          />
          <Button
            title="Exportar CSV"
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => {
              void exportCsvFile()
            }}
          />
          {section === 'csv' ? feedback : null}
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
