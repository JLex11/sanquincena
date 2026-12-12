import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  Button,
  Card,
  type FieldQuickAction,
  FormChapter,
  SelectField,
  SheetFormLayout,
  sanitizeDecimalInput,
  TextField,
} from '../../components/ui'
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
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState } from '../../state/financialSelectors'
import { deletePocketQrFile } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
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
  const { createPocket, updatePocket, archivePocket } = useFinancialActions()
  const { colors, fonts, radii, spacing, typography } = useTheme()

  const pocketId = route.params?.pocketId
  const pocket = pocketId ? state.pockets.find((item) => item.id === pocketId) : undefined
  const isEdit = pocketId !== undefined
  const isSystem = pocket?.system === true
  const initialName = pocket?.name ?? ''
  const initialRate = isSystem ? '0' : rateAsPercent(pocket?.rateEA ?? 0)
  const initialAccountRef = pocket?.accountRef ?? ''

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
  const [confirmDiscard, setConfirmDiscard] = useState(false)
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
  const maskedAccountRef = pocket ? maskedPocketAccountRef(pocket) : undefined
  const balanceLine = `Saldo actual ${formatCOP(balance)}${maskedAccountRef !== undefined ? ` · ${maskedAccountRef}` : ''}`
  const estimatedAnnualYield =
    parsedRate === null ? null : Math.round(Math.max(0, balance) * (parsedRate / 100))
  const activeRules = pocket
    ? state.rules.filter((rule) => rule.active && rule.pocketId === pocket.id)
    : []
  const otherPockets = activePockets(state).filter((item) => item.id !== pocket?.id)
  const otherPocketOptions = otherPockets.map((item) => ({
    value: item.id,
    label: item.name,
    detail: `Saldo ${formatCOP(item.balance)}`,
  }))

  const close = useCallback(() => {
    if (confirmDiscard) setConfirmDiscard(false)
    else if (confirmArchive) {
      setConfirmArchive(false)
      setArchiveError('')
    } else if (dirty) setConfirmDiscard(true)
    else navigation.goBack()
  }, [confirmArchive, confirmDiscard, dirty, navigation])

  const canDismiss = dirty || confirmDiscard || confirmArchive

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: close,
      onSheetDismissAttempt: canDismiss ? close : undefined,
    })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, close, canDismiss])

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
      setSaveError('El bolsillo ya no está disponible.')
      return
    }
    if (nameError) {
      setNameTouched(true)
      nameInput.current?.focus()
      return
    }
    if (normalizedAccountRef !== '') {
      const validationError = validatePocketAccountRef(normalizedAccountRef)
      if (validationError !== null) {
        setAccountRefError(validationError)
        accountInput.current?.focus()
        return
      }
    }
    if (parsedRate === null) {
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
      navigation.goBack()
    } catch {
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
      navigation.goBack()
    } catch {
      hapticNotification('error')
      saving.current = false
      setArchiveError('No se pudo archivar el bolsillo. Inténtalo de nuevo.')
    }
  }

  const title = confirmDiscard
    ? '¿Descartar cambios?'
    : confirmArchive
      ? 'Archivar bolsillo'
      : isEdit
        ? 'Configurar bolsillo'
        : 'Nuevo bolsillo'
  const closeLabel = confirmDiscard || confirmArchive ? 'Atrás' : 'Cerrar'

  return (
    <SheetFormLayout
      title={title}
      closeLabel={closeLabel}
      onClose={close}
      rightAction={
        confirmDiscard || confirmArchive ? (
          <Button
            variant="icon"
            accessibilityLabel="Atrás"
            onPress={close}
            leftIcon={
              <Icon
                name="arrow"
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onSurface, rotate: 180 }}
              />
            }
          />
        ) : undefined
      }
    >
      {confirmDiscard ? (
        <>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
            fontWeight={typography.bodyMd.fontWeight}
          >
            {isEdit
              ? 'Se perderán tus cambios pendientes. Los cambios del QR ya guardados no se revierten.'
              : 'Los cambios aún no se han guardado.'}
          </Text>
          <Button title="Seguir editando" fullWidth onPress={() => setConfirmDiscard(false)} />
          <Button
            title="Descartar"
            variant="destructive"
            fullWidth
            onPress={() => navigation.goBack()}
          />
        </>
      ) : isEdit && !pocket ? (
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
          <Button
            title="Cancelar"
            variant="subtle"
            fullWidth
            onPress={() => {
              setConfirmArchive(false)
              setArchiveError('')
            }}
          />
        </>
      ) : (
        <>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              minHeight: 58,
              padding: spacing.md,
            }}
            style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
          >
            <View
              layout={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Icon
                name={isEdit ? (pocket?.rateEA ? 'loan' : 'wallet') : 'plus'}
                resizeMode="contain"
                layout={{ width: 17, height: 17 }}
                style={{ tintColor: colors.primary }}
              />
            </View>
            <View layout={{ flex: 1, gap: spacing.xxs }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.labelLg.fontSize}
                lineHeight={typography.labelLg.lineHeight}
                fontWeight="semibold"
                numberOfLines={1}
              >
                {isEdit ? (pocket?.name ?? '') : 'Nuevo bolsillo'}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                numberOfLines={2}
              >
                {isEdit ? balanceLine : 'Empieza sin saldo; luego puedes transferirle dinero.'}
              </Text>
            </View>
          </View>

          <FormChapter title="Nombre y cuenta" />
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

          <TextField
            label="Cuenta, número Nequi o llave"
            inputRef={accountInput}
            value={accountRef}
            placeholder="Ej. 3001234567 o tu llave Bre-B"
            accessibilityLabel="Cuenta, número Nequi o llave"
            hint="Opcional. Se guarda completo, pero al transferir solo verás una parte."
            error={accountRefError}
            onChangeText={(value) => {
              setAccountRef(value)
              setAccountRefError('')
              setSaveError('')
            }}
          />
          {qrWillBeCleared ? (
            <Card variant="warning" padding={spacing.md}>
              <Text {...typography.bodySm} color={colors.onWarningContainer}>
                Al guardar se quitará el QR de la cuenta anterior.
              </Text>
            </Card>
          ) : null}

          <FormChapter title="Rendimiento" />
          {isSystem ? (
            <>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.md,
                  padding: spacing.md,
                }}
                style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
              >
                <Text
                  color={colors.onSurface}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  Tasa efectiva anual
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  font={fonts.tabularBold}
                  fontSize={typography.labelLg.fontSize}
                  lineHeight={typography.labelLg.lineHeight}
                >
                  0 % E.A.
                </Text>
              </View>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                La cuenta operativa no genera rendimiento.
              </Text>
            </>
          ) : (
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
          )}

          {isEdit && !isSystem && estimatedAnnualYield !== null ? (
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
              {balance <= 0 || parsedRate === 0 ? (
                <Text
                  color={colors.onPrimaryContainer}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {balance <= 0
                    ? 'Solo el saldo positivo genera rendimiento.'
                    : 'Con una tasa de 0 %, no se genera rendimiento.'}
                </Text>
              ) : null}
            </View>
          ) : null}

          {isEdit && pocket ? (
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
