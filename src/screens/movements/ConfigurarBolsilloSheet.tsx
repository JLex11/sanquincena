import { useNavigation } from 'nitro-ui-navigation'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useRef, useState } from 'react'
import {
  Button,
  Card,
  type FieldQuickAction,
  FormChapter,
  SelectField,
  SettingsRow,
  SheetBackButton,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
import { FormRow } from '../../components/ui/FormRow'
import { formatCOP } from '../../domain/format'
import {
  activePockets,
  isPocketNameTaken,
  isPocketQrFileNameTaken,
  MAX_POCKET_NAME_LENGTH,
  maskedPocketAccountRef,
  normalizePocketAccountRef,
  OPERATING_POCKET_ID,
  validatePocketAccountRef,
  validatePocketName,
} from '../../domain/pockets'
import type { PocketId } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  MovementsStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useExperience,
  useFinancialActions,
  useFinancialState,
  usePocketAvailability,
} from '../../state/financialSelectors'
import { deletePocketQrFile } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { PocketQrReceiveSection } from './PocketQrSection'

const RATE_PRESETS = ['0', '8', '10', '12'] as const

function rateAsPercent(rate: number): string {
  const [coefficient = '0', exponent = '0'] = String(rate).split('e')
  const [whole = '0', fraction = ''] = coefficient.split('.')
  const digits = whole + fraction
  const decimalPosition = whole.length + Number(exponent) + 2
  let result: string
  if (decimalPosition <= 0) result = `0.${'0'.repeat(-decimalPosition)}${digits}`
  else if (decimalPosition >= digits.length)
    result = digits + '0'.repeat(decimalPosition - digits.length)
  else result = `${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`
  return result.replace(/^0+(?=\d)/, '')
}

function parseRate(rate: string): number | null {
  const normalized = rate.trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null
  const value = Number(normalized)
  return Number.isFinite(value) && value >= 0 && value <= 1000 ? value : null
}

export function ConfigurarBolsilloSheet({
  navigation,
  route,
}: {
  navigation: StackNavigationProp<MovementsStackParamList, 'ConfigurarBolsilloSheet'>
  route: ScreenRouteProp<MovementsStackParamList, 'ConfigurarBolsilloSheet'>
}) {
  const state = useFinancialState()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { createPocket, updatePocket, archivePocket } = useFinancialActions()
  const { colors, fonts, radii, spacing, typography } = useTheme()

  const pocketId = route.params?.pocketId
  const pocket = pocketId ? state.pockets.find((item) => item.id === pocketId) : undefined
  const isEdit = pocketId !== undefined
  const isSystem = pocket?.system === true
  const initialName = pocket?.name ?? ''
  const initialRate = isSystem ? '0' : rateAsPercent(pocket?.rateEA ?? 0)
  const initialAccountRef = pocket?.accountRef ?? ''
  const advanced = useExperience() === 'advanced'
  const [showAccount, setShowAccount] = useState(Boolean(initialAccountRef || pocket?.qrFileName))
  const [showInterest, setShowInterest] = useState(advanced || initialRate !== '0')

  const [name, setName] = useState(initialName)
  const nameInput = useRef<TextInputRef | null>(null)
  const accountInput = useRef<TextInputRef | null>(null)
  const rateInput = useRef<TextInputRef | null>(null)
  const [nameTouched, setNameTouched] = useState(false)
  const [rate, setRate] = useState(initialRate)
  const [rateError, setRateError] = useState('')
  const [accountRef, setAccountRef] = useState(initialAccountRef)
  const [accountRefError, setAccountRefError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [archiveError, setArchiveError] = useState('')
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiveBalanceTo, setArchiveBalanceTo] = useState<PocketId>(OPERATING_POCKET_ID)
  const [archiveRulesTo, setArchiveRulesTo] = useState<PocketId>(OPERATING_POCKET_ID)
  const saving = useRef(false)

  const parsedRate = parseRate(rate)
  const initialParsedRate = parseRate(initialRate)
  const nameDirty = name !== initialName
  const nameError =
    validatePocketName(name) ??
    (isPocketNameTaken(state.pockets, name, pocketId)
      ? 'Ya existe un bolsillo con ese nombre.'
      : undefined)
  const rateDirty =
    !isSystem && (parsedRate === null ? rate !== initialRate : parsedRate !== initialParsedRate)
  const normalizedAccountRef = normalizePocketAccountRef(accountRef)
  const accountRefDirty = isEdit
    ? normalizedAccountRef !== normalizePocketAccountRef(initialAccountRef)
    : normalizedAccountRef !== ''
  const dirty = isEdit
    ? nameDirty || rateDirty || accountRefDirty
    : name.trim() !== '' || rate !== '0' || accountRefDirty
  // The stored QR encodes the previous reference: changing the number makes
  // it unsafe to keep showing/using the QR, so saving clears it (with the
  // warning rendered under the field).
  const qrWillBeCleared =
    isEdit && accountRefDirty && pocket !== undefined && (pocket.qrFileName ?? '') !== ''

  const balance = pocket?.balance ?? 0
  const availability = usePocketAvailability()
  const account = pocket ? availability.get(pocket.id) : undefined
  const balanceDetail = [
    formatCOP(balance),
    account?.committed ? `${formatCOP(account.committed)} en pagos pendientes` : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  const maskedAccountRef = pocket ? maskedPocketAccountRef(pocket) : undefined
  const estimatedAnnualYield =
    parsedRate === null ? null : Math.round(Math.max(0, balance) * (parsedRate / 100))
  const activeRules = pocket
    ? state.rules.filter((rule) => rule.active && rule.pocketId === pocket.id)
    : []
  const linkedGoals =
    isEdit && pocket
      ? (state.goals?.filter((goal) => goal.pocketId === pocket.id && goal.status === 'active') ??
        [])
      : []
  const otherPockets = activePockets(state).filter((item) => item.id !== pocket?.id)
  const otherPocketOptions = otherPockets.map((item) => ({
    value: item.id,
    label: item.name,
    detail: `Saldo ${formatCOP(item.balance)}`,
  }))

  const { recovery, clearDraft } = useSheetDraft(
    `pocket:${pocketId ?? 'new'}`,
    { name, rate, accountRef },
    (saved) => {
      setName(saved.name)
      setRate(saved.rate)
      setAccountRef(saved.accountRef)
      if (saved.rate !== '0') setShowInterest(true)
      if (saved.accountRef) setShowAccount(true)
      setRateError('')
      setAccountRefError('')
      setSaveError('')
    },
  )
  const cancelArchive = useCallback(() => {
    setConfirmArchive(false)
    setArchiveError('')
  }, [])
  const back = confirmArchive ? cancelArchive : undefined
  const close = useSheetBack(navigation, back, back)

  const quickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () =>
      RATE_PRESETS.map((preset) => ({
        label: `${preset} %`,
        active: parsedRate === Number(preset),
        onPress: () => {
          setRate(preset)
          setRateError('')
          setSaveError('')
        },
      })),
    [parsedRate],
  )

  const save = () => {
    if (saving.current) return
    if (isEdit && !pocket) {
      hapticNotification('warning')
      setSaveError('El bolsillo ya no está disponible.')
      return
    }
    if (nameError) {
      hapticNotification('warning')
      setNameTouched(true)
      nameInput.current?.focus()
      return
    }
    if (normalizedAccountRef !== '') {
      const validationError = validatePocketAccountRef(normalizedAccountRef)
      if (validationError !== null) {
        hapticNotification('warning')
        setAccountRefError(validationError)
        accountInput.current?.focus()
        return
      }
    }
    if (parsedRate === null) {
      hapticNotification('warning')
      setRateError('Ingresa una tasa entre 0 y 1.000 %.')
      rateInput.current?.focus()
      return
    }
    saving.current = true
    try {
      const result =
        isEdit && pocket
          ? updatePocket(pocket.id, {
              name,
              accountRef: normalizedAccountRef,
              ...(qrWillBeCleared ? { qrFileName: '' } : {}),
              ...(isSystem ? {} : { rateEA: parsedRate / 100 }),
            })
          : createPocket({
              name,
              rateEA: parsedRate / 100,
              accountRef: normalizedAccountRef,
            })
      if (!result.ok) {
        hapticNotification('error')
        setSaveError(result.error)
        saving.current = false
        return
      }
      if (
        qrWillBeCleared &&
        pocket?.qrFileName &&
        !isPocketQrFileNameTaken(state.pockets, pocket.qrFileName, pocket.id) &&
        !state.vehicles?.some((vehicle) => vehicle.photoFileName === pocket.qrFileName)
      ) {
        void deletePocketQrFile(pocket.qrFileName)
      }
      hapticNotification('success')
      clearDraft()
      navigation.goBack()
    } catch {
      hapticNotification('error')
      saving.current = false
      setSaveError('No se pudo guardar el bolsillo. Inténtalo de nuevo.')
    }
  }

  const startArchive = () => {
    if (!pocket || saving.current) return
    setArchiveError('')
    setSaveError('')
    const fallback = otherPockets.some((item) => item.id === OPERATING_POCKET_ID)
      ? OPERATING_POCKET_ID
      : otherPockets[0]?.id
    if (fallback) {
      setArchiveBalanceTo(fallback)
      setArchiveRulesTo(fallback)
    }
    hapticNotification('warning')
    setConfirmArchive(true)
  }

  const confirmArchivePocket = () => {
    if (!pocket || saving.current) return
    saving.current = true
    try {
      const result = archivePocket(pocket.id, {
        transferBalanceTo: archiveBalanceTo,
        reassignRulesTo: archiveRulesTo,
      })
      if (!result.ok) {
        hapticNotification('error')
        setArchiveError(result.error)
        saving.current = false
        return
      }
      hapticNotification('success')
      clearDraft()
      navigation.goBack()
    } catch {
      hapticNotification('error')
      saving.current = false
      setArchiveError('No se pudo archivar el bolsillo. Inténtalo de nuevo.')
    }
  }

  const title = confirmArchive
    ? 'Archivar bolsillo'
    : isEdit
      ? 'Configurar bolsillo'
      : 'Nuevo bolsillo'
  const closeLabel = confirmArchive ? 'Atrás' : 'Cerrar'

  return (
    <SheetFormLayout
      wide
      recovery={confirmArchive || (isEdit && !pocket) ? null : recovery}
      title={title}
      subtitle={
        confirmArchive
          ? undefined
          : pocket
            ? maskedAccountRef
            : isEdit
              ? undefined
              : 'Empieza en $0. Puedes registrar una transferencia después.'
      }
      closeLabel={closeLabel}
      onClose={close}
      leftAction={confirmArchive ? <SheetBackButton label="Atrás" onPress={close} /> : undefined}
    >
      {isEdit && !pocket ? (
        <>
          <Text
            color={colors.error}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            El bolsillo ya no está disponible.
          </Text>
          <Button title="Cerrar" fullWidth onPress={() => navigation.goBack()} />
        </>
      ) : confirmArchive && pocket ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {`Ya no podrás elegir ${pocket.name} para nuevos movimientos.`}
          </Text>

          {pocket.balance !== 0 ? (
            <>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {`Tiene un saldo de ${formatCOP(pocket.balance)}. Elige dónde moverlo.`}
              </Text>
              <SelectField<PocketId>
                label="Mover el saldo a"
                accessibilityLabel="Bolsillo que recibe el saldo"
                options={otherPocketOptions}
                value={archiveBalanceTo}
                onChange={setArchiveBalanceTo}
              />
            </>
          ) : (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              El bolsillo no tiene saldo.
            </Text>
          )}

          {activeRules.length > 0 ? (
            <>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {activeRules.length === 1
                  ? 'Un movimiento usa este bolsillo.'
                  : `${activeRules.length} movimientos usan este bolsillo.`}
              </Text>
              <SelectField<PocketId>
                label="Nuevo bolsillo para estos movimientos"
                accessibilityLabel="Bolsillo para estos movimientos"
                options={otherPocketOptions}
                value={archiveRulesTo}
                onChange={setArchiveRulesTo}
              />
            </>
          ) : null}

          {archiveError ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {archiveError}
            </Text>
          ) : null}

          <Button
            title="Archivar bolsillo"
            variant="destructive"
            fullWidth
            onPress={confirmArchivePocket}
          />
          <Button title="Cancelar" variant="subtle" fullWidth onPress={cancelArchive} />
        </>
      ) : (
        <>
          {pocket ? (
            <SettingsRow
              title={pocket.archived || dirty ? 'Saldo actual' : 'Revisar saldo'}
              subtitle={balanceDetail}
              isLast
              onPress={
                pocket.archived || dirty
                  ? undefined
                  : () => navigation.replace('AjustarSaldoSheet', { pocketId: pocket.id })
              }
            />
          ) : null}
          <FormRow
            first={
              <TextField
                label="Nombre"
                inputRef={nameInput}
                error={nameTouched ? nameError : undefined}
                hint={
                  name.trim().length === MAX_POCKET_NAME_LENGTH
                    ? `Máximo ${MAX_POCKET_NAME_LENGTH} caracteres.`
                    : undefined
                }
                value={name}
                placeholder="Ej. Ahorro para viaje"
                accessibilityLabel="Nombre del bolsillo"
                onChangeText={(value) => {
                  setName(value)
                  setNameTouched(true)
                  setSaveError('')
                }}
              />
            }
            second={
              showAccount ? (
                <TextField
                  label="Cuenta o llave (opcional)"
                  inputRef={accountInput}
                  value={accountRef}
                  placeholder="Ej. 3001234567 o tu llave Bre-B"
                  accessibilityLabel="Cuenta, número Nequi o llave"
                  hint="Se guarda el dato completo. Al registrar una transferencia se muestra solo una parte."
                  error={accountRefError}
                  onChangeText={(value) => {
                    setAccountRef(value)
                    setAccountRefError('')
                    setSaveError('')
                  }}
                />
              ) : (
                <Button
                  variant="ghost"
                  title="Agregar cuenta o llave"
                  onPress={() => setShowAccount(true)}
                />
              )
            }
          />
          {qrWillBeCleared ? (
            <Card variant="warning" padding={spacing.md}>
              <Text {...typography.bodySm} color={colors.onWarningContainer}>
                Al guardar se quitará el QR de la cuenta anterior.
              </Text>
            </Card>
          ) : null}

          {!isSystem &&
            (showInterest ? (
              <>
                <TextField
                  label="Tasa efectiva anual"
                  inputRef={rateInput}
                  value={rate}
                  placeholder="Ej. 10,5"
                  keyboardType="decimal"
                  suffix="% E.A."
                  accessibilityLabel="Tasa efectiva anual en porcentaje"
                  onBeforeTextChange={(edit) =>
                    sanitizeDecimalInput(edit.text, edit.proposedText, 15, 20)
                  }
                  onChangeText={(value) => {
                    setRate(value)
                    setRateError('')
                    setSaveError('')
                  }}
                  quickActions={quickActions}
                  compactQuickActions
                  error={rateError}
                />
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  Se calcula a diario sobre el saldo positivo.
                </Text>
              </>
            ) : (
              <Button
                variant="ghost"
                title="Agregar tasa de interés"
                onPress={() => setShowInterest(true)}
              />
            ))}

          {isEdit && !isSystem && estimatedAnnualYield !== null && estimatedAnnualYield > 0 ? (
            <View
              layout={{ gap: spacing.xs, padding: spacing.md }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.md }}
            >
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={colors.onPrimaryContainer}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight="semibold"
                  layout={{ flexShrink: 1 }}
                >
                  Estimado en un año
                </Text>
                <Text
                  color={colors.onPrimaryContainer}
                  font={fonts.tabularBold}
                  fontSize={typography.labelLg.fontSize}
                  lineHeight={typography.labelLg.lineHeight}
                >
                  {formatCOP(estimatedAnnualYield, { signed: estimatedAnnualYield > 0 })}
                </Text>
              </View>
              <Text
                color={colors.onPrimaryContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Si mantienes este saldo.
              </Text>
            </View>
          ) : null}

          {isEdit && pocket && linkedGoals.length > 0 ? (
            <View layout={{ gap: spacing.xs }}>
              {linkedGoals.map((goal, index) => (
                <SettingsRow
                  key={goal.id}
                  icon="target"
                  title={goal.title}
                  subtitle="Meta vinculada"
                  value="Ver meta"
                  isLast={index === linkedGoals.length - 1}
                  onPress={() => rootNavigation.navigate('MetaFormSheet', { goalId: goal.id })}
                />
              ))}
            </View>
          ) : null}

          {isEdit && pocket && !qrWillBeCleared ? (
            <>
              <FormChapter title="Recibir transferencias" />
              <PocketQrReceiveSection pocket={pocket} />
            </>
          ) : null}
          {isEdit && !isSystem ? (
            <View layout={{ gap: spacing.sm }}>
              <Button
                title="Archivar bolsillo"
                variant="destructiveGhost"
                fullWidth
                onPress={startArchive}
              />
            </View>
          ) : null}
          {saveError ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {saveError}
            </Text>
          ) : null}

          <Button
            title={isEdit ? 'Guardar cambios' : 'Crear bolsillo'}
            fullWidth
            disabled={isEdit && !dirty}
            onPress={save}
          />
        </>
      )}
    </SheetFormLayout>
  )
}
