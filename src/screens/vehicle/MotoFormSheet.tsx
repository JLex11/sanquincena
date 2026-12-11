import { useNavigation } from 'nitro-ui-navigation'
import { Image, Text, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, isValidISODateInput, SheetFormLayout, TextField } from '../../components/ui'
import { normalizePlate } from '../../domain/vehicles'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useActiveVehicle, useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { deletePocketQrFile, pickPocketQrFileName } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'

type CalendarField = 'purchase' | 'license'

export function MotoFormSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoFormSheet'>>()
  const existing = useActiveVehicle()
  const { upsertVehicle } = useFinancialActions()
  const todayISO = useTodayISO()
  const { colors, fonts, radii, spacing, typography } = useTheme()

  const [alias, setAlias] = useState(existing?.alias ?? '')
  const [brand, setBrand] = useState(existing?.brand ?? '')
  const [model, setModel] = useState(existing?.model ?? '')
  const [yearText, setYearText] = useState(existing?.year?.toString() ?? '')
  const [plate, setPlate] = useState(existing?.plate ?? '')
  const [engineCcText, setEngineCcText] = useState(existing?.engineCc?.toString() ?? '')
  const [currentKmText, setCurrentKmText] = useState(existing?.currentKm?.toString() ?? '')
  const [color, setColor] = useState(existing?.color ?? '')
  const [purchaseDate, setPurchaseDate] = useState(existing?.purchaseDateISO ?? '')
  const [licenseExpiry, setLicenseExpiry] = useState(existing?.licenseExpiryISO ?? '')
  const [photoFileName, setPhotoFileName] = useState<string | undefined>(existing?.photoFileName)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [pickingPhoto, setPickingPhoto] = useState(false)
  const [kmError, setKmError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [calendarField, setCalendarField] = useState<CalendarField | null>(null)
  const [openDateActions, setOpenDateActions] = useState<CalendarField | null>(null)
  const [, setCalendarRevision] = useState(0)
  const photoState = useVehiclePhotoImageState(photoFileName)

  const inCalendar = calendarField !== null

  const savingRef = useRef(false)
  const savedRef = useRef(false)
  const photoFileNameRef = useRef(photoFileName)
  photoFileNameRef.current = photoFileName
  const existingPhotoRef = useRef(existing?.photoFileName)

  // Deletes a newly picked photo that was never saved. Runs on explicit
  // cancel, on sheet dismiss attempts (swipe/back) and on unmount; the
  // saved flag keeps a successful save from deleting the persisted file.
  const discardTransientPhoto = useCallback(() => {
    if (savedRef.current) return
    const transient = photoFileNameRef.current
    if (transient !== undefined && transient !== existingPhotoRef.current) {
      void deletePocketQrFile(transient)
    }
  }, [])

  useLayoutEffect(() => {
    const closeToForm = () => {
      discardTransientPhoto()
      navigation.goBack()
    }
    navigation.setOptions({
      onAndroidBackPress: calendarField === null ? closeToForm : () => setCalendarField(null),
      onSheetDismissAttempt: calendarField === null ? closeToForm : () => setCalendarField(null),
    })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [calendarField, navigation, discardTransientPhoto])

  useEffect(() => () => discardTransientPhoto(), [discardTransientPhoto])

  const handleCancel = () => {
    discardTransientPhoto()
    navigation.goBack()
  }

  const pickPhoto = async () => {
    if (pickingPhoto) return
    setPhotoError(null)
    setPickingPhoto(true)
    try {
      const picked = await pickPocketQrFileName()
      if (picked === null) return
      if (
        photoFileName !== undefined &&
        photoFileName !== existing?.photoFileName &&
        photoFileName !== picked
      ) {
        void deletePocketQrFile(photoFileName)
      }
      setPhotoFileName(picked)
    } catch {
      setPhotoError('No se pudo abrir el selector de fotos.')
    } finally {
      setPickingPhoto(false)
    }
  }

  const removePhoto = () => {
    setPhotoError(null)
    if (photoFileName !== undefined && photoFileName !== existing?.photoFileName) {
      void deletePocketQrFile(photoFileName)
    }
    setPhotoFileName(undefined)
  }

  const handleSave = () => {
    if (savingRef.current) return
    setError(null)
    setKmError(null)
    const trimmedYear = yearText.trim()
    let year: number | undefined
    if (trimmedYear !== '') {
      if (!/^\d+$/.test(trimmedYear)) {
        setError('El año debe estar entre 1980 y 2100.')
        return
      }
      year = Number.parseInt(trimmedYear, 10)
      if (!Number.isInteger(year) || year < 1980 || year > 2100) {
        setError('El año debe estar entre 1980 y 2100.')
        return
      }
    }
    const trimmedCc = engineCcText.trim()
    let engineCc: number | undefined
    if (trimmedCc !== '') {
      if (!/^\d+$/.test(trimmedCc)) {
        setError('El cilindraje no es válido.')
        return
      }
      engineCc = Number.parseInt(trimmedCc, 10)
      if (!Number.isFinite(engineCc) || engineCc <= 0 || engineCc > 10000) {
        setError('El cilindraje no es válido.')
        return
      }
    }
    const trimmedKm = currentKmText.trim()
    let currentKm: number | undefined
    if (trimmedKm !== '') {
      if (!/^\d+$/.test(trimmedKm)) {
        setKmError('El kilometraje debe ser un entero mayor o igual a 0.')
        return
      }
      currentKm = Number.parseInt(trimmedKm, 10)
      if (!Number.isInteger(currentKm) || currentKm < 0 || currentKm > 2_000_000) {
        setKmError('El kilometraje debe ser un entero mayor o igual a 0.')
        return
      }
    }
    if (purchaseDate !== '' && !isValidISODateInput(purchaseDate)) {
      setError('La fecha de compra debe tener el formato AAAA-MM-DD.')
      return
    }
    if (licenseExpiry !== '' && !isValidISODateInput(licenseExpiry)) {
      setError('La fecha de vencimiento de la licencia debe tener el formato AAAA-MM-DD.')
      return
    }

    savingRef.current = true
    const result = upsertVehicle({
      ...(existing !== undefined ? { id: existing.id } : {}),
      kind: existing?.kind ?? 'moto',
      alias: alias.trim(),
      ...(brand.trim() !== '' ? { brand: brand.trim() } : {}),
      ...(model.trim() !== '' ? { model: model.trim() } : {}),
      ...(year !== undefined ? { year } : {}),
      ...(plate.trim() !== '' ? { plate: plate.trim() } : {}),
      ...(photoFileName !== undefined ? { photoFileName } : {}),
      ...(currentKm !== undefined ? { currentKm } : {}),
      ...(engineCc !== undefined ? { engineCc } : {}),
      ...(color.trim() !== '' ? { color: color.trim() } : {}),
      ...(purchaseDate !== '' ? { purchaseDateISO: purchaseDate } : {}),
      ...(licenseExpiry !== '' ? { licenseExpiryISO: licenseExpiry } : {}),
    })
    if (!result.ok) {
      savingRef.current = false
      setError(result.error)
      return
    }
    if (existing?.photoFileName !== undefined && existing.photoFileName !== photoFileName) {
      void deletePocketQrFile(existing.photoFileName)
    }
    savedRef.current = true
    navigation.goBack()
  }

  const calendarValue = calendarField === 'license' ? licenseExpiry : purchaseDate
  const hasPhoto = photoFileName !== undefined && photoFileName !== ''
  const previewPlate = normalizePlate(plate)

  return (
    <SheetFormLayout
      title={inCalendar ? 'Elegir fecha' : existing !== undefined ? 'Tu moto' : 'Registra tu moto'}
      subtitle={
        inCalendar
          ? undefined
          : existing !== undefined
            ? 'Ajusta los datos de tu moto.'
            : 'Cuéntanos lo básico de tu moto y luego agrega sus gastos.'
      }
      onClose={() => (inCalendar ? setCalendarField(null) : handleCancel())}
      rightAction={
        inCalendar ? (
          <BackToMovement label="Volver a la moto" onPress={() => setCalendarField(null)} />
        ) : undefined
      }
      footer={
        inCalendar ? undefined : (
          <View layout={{ gap: spacing.sm }}>
            {error !== null ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {error}
              </Text>
            ) : null}
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Cancelar"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={handleCancel}
              />
              <Button
                title={existing !== undefined ? 'Guardar cambios' : 'Guardar'}
                variant="primary"
                layout={{ flex: 1 }}
                onPress={handleSave}
              />
            </View>
          </View>
        )
      }
    >
      {inCalendar ? (
        <MovementCalendar
          value={isValidISODateInput(calendarValue) ? calendarValue : todayISO}
          today={todayISO}
          onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
          onSelect={(date) => {
            if (calendarField === 'license') {
              setLicenseExpiry(date)
            } else {
              setPurchaseDate(date)
            }
            setCalendarField(null)
          }}
        />
      ) : (
        <View layout={{ gap: spacing.lg }}>
          <View layout={{ alignItems: 'center', gap: spacing.sm }}>
            <View
              layout={{
                width: 96,
                height: 96,
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              {photoState.status === 'ready' ? (
                <Image image={photoState.image} resizeMode="cover" layout={{ flex: 1 }} />
              ) : (
                <Icon
                  name="moto"
                  resizeMode="contain"
                  layout={{ width: 36, height: 36 }}
                  style={{ tintColor: colors.onPrimaryContainer }}
                />
              )}
            </View>
            <View layout={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm }}>
              <Button
                title={hasPhoto ? 'Cambiar foto' : 'Agregar foto'}
                variant="secondary"
                size="sm"
                disabled={pickingPhoto}
                onPress={() => void pickPhoto()}
              />
              {hasPhoto ? (
                <Button
                  title="Quitar foto"
                  variant="destructiveGhost"
                  size="sm"
                  onPress={removePhoto}
                />
              ) : null}
            </View>
            {photoError !== null ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                textAlign="center"
              >
                {photoError}
              </Text>
            ) : null}
          </View>

          <View layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Datos de la moto
            </Text>
            <TextField
              label="Nombre"
              value={alias}
              onChangeText={setAlias}
              placeholder="Ej. La Poderosa"
            />
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <TextField
                label="Marca"
                value={brand}
                onChangeText={setBrand}
                placeholder="Ej. Honda"
                layout={{ flex: 1 }}
              />
              <TextField
                label="Modelo"
                value={model}
                onChangeText={setModel}
                placeholder="Ej. CB 160F"
                layout={{ flex: 1 }}
              />
            </View>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <View layout={{ flex: 1, gap: spacing.xs }}>
                <TextField
                  label="Placa"
                  value={plate}
                  onChangeText={setPlate}
                  placeholder="Ej. ABC12D"
                />
                {previewPlate !== '' ? (
                  <View
                    layout={{
                      alignSelf: 'flex-start',
                      paddingHorizontal: spacing.sm,
                      paddingVertical: spacing.xxs,
                    }}
                    style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
                  >
                    <Text
                      color={colors.onPrimaryContainer}
                      font={fonts.tabularBold}
                      fontSize={typography.monoMd.fontSize}
                      lineHeight={typography.monoMd.lineHeight}
                      fontWeight={typography.monoMd.fontWeight}
                    >
                      {previewPlate}
                    </Text>
                  </View>
                ) : null}
              </View>
              <TextField
                label="Año"
                value={yearText}
                onChangeText={setYearText}
                keyboardType="numeric"
                placeholder="Ej. 2022"
                layout={{ flex: 1 }}
              />
            </View>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <TextField
                label="Cilindraje cc"
                value={engineCcText}
                onChangeText={setEngineCcText}
                keyboardType="numeric"
                placeholder="Ej. 160"
                layout={{ flex: 1 }}
              />
              <TextField
                label="Color"
                value={color}
                onChangeText={setColor}
                placeholder="Ej. Negro"
                layout={{ flex: 1 }}
              />
            </View>
            <TextField
              label="Kilometraje actual (km)"
              value={currentKmText}
              onChangeText={(text) => {
                setCurrentKmText(text)
                setKmError(null)
              }}
              keyboardType="numeric"
              placeholder="Ej. 12400"
              error={kmError ?? undefined}
            />
          </View>

          <View layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Fechas (opcional)
            </Text>
            <MovementDateField
              label="Fecha de compra (opcional)"
              value={purchaseDate}
              placeholder="Sin fecha de compra"
              hint="Puedes dejarla vacía."
              actions={
                purchaseDate
                  ? [{ label: 'Sin fecha de compra', onPress: () => setPurchaseDate('') }]
                  : []
              }
              open={openDateActions === 'purchase'}
              onToggle={() =>
                setOpenDateActions((current) => (current === 'purchase' ? null : 'purchase'))
              }
              onCalendar={() => {
                setOpenDateActions(null)
                setCalendarField('purchase')
              }}
            />
            <MovementDateField
              label="Vencimiento de la licencia (opcional)"
              value={licenseExpiry}
              placeholder="Sin fecha de licencia"
              hint="Solo informativo: no crea ningún gasto."
              actions={
                licenseExpiry
                  ? [
                      {
                        label: 'Sin fecha de licencia',
                        onPress: () => setLicenseExpiry(''),
                      },
                    ]
                  : []
              }
              open={openDateActions === 'license'}
              onToggle={() =>
                setOpenDateActions((current) => (current === 'license' ? null : 'license'))
              }
              onCalendar={() => {
                setOpenDateActions(null)
                setCalendarField('license')
              }}
            />
          </View>
        </View>
      )}
    </SheetFormLayout>
  )
}
