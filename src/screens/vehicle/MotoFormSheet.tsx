import { useNavigation } from 'nitro-ui-navigation'
import { Image, Text, View } from 'nitro-ui-renderer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  Button,
  FormChapter,
  isValidISODateInput,
  SegmentedControl,
  SheetBackButton,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import type { VehicleKind } from '../../domain/types'
import { normalizePlate } from '../../domain/vehicles'
import { hapticNotification } from '../../native/haptics'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useActiveVehicle, useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { deletePocketQrFile, pickPocketQrFileName } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'
import { vehicleLabels } from './vehicleCopy'

type CalendarField = 'purchase' | 'license'

export function MotoFormSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoFormSheet'>>()
  const existing = useActiveVehicle()
  const { upsertVehicle } = useFinancialActions()
  const todayISO = useTodayISO()
  const { colors, fonts, radii, spacing, typography } = useTheme()

  const [kind, setKind] = useState<VehicleKind>(existing?.kind ?? 'moto')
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
  const [error, setError] = useState<{
    field: 'year' | 'cc' | 'purchase' | 'license' | 'vehicle'
    message: string
  } | null>(null)
  const clearError = (field: NonNullable<typeof error>['field']) => {
    if (error?.field === field) setError(null)
  }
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

  // Temporary photos are deleted on unmount and cannot be recovered with the text fields.
  const discardTransientPhoto = useCallback(() => {
    if (savedRef.current) return
    const transient = photoFileNameRef.current
    if (transient !== undefined && transient !== existingPhotoRef.current) {
      void deletePocketQrFile(transient)
    }
  }, [])

  const returnToForm = useCallback(() => setCalendarField(null), [])
  const calendarBack = inCalendar ? returnToForm : undefined
  const close = useSheetBack(navigation, calendarBack, calendarBack)
  const { recovery, clearDraft } = useSheetDraft(
    `vehicle:${existing?.id ?? 'new'}`,
    {
      kind,
      alias,
      brand,
      model,
      yearText,
      plate,
      engineCcText,
      currentKmText,
      color,
      purchaseDate,
      licenseExpiry,
    },
    (saved) => {
      setKind(saved.kind === 'carro' ? 'carro' : 'moto')
      setAlias(saved.alias)
      setBrand(saved.brand)
      setModel(saved.model)
      setYearText(saved.yearText)
      setPlate(saved.plate)
      setEngineCcText(saved.engineCcText)
      setCurrentKmText(saved.currentKmText)
      setColor(saved.color)
      setPurchaseDate(saved.purchaseDate)
      setLicenseExpiry(saved.licenseExpiry)
      setKmError(null)
      setError(null)
    },
  )
  useEffect(() => () => discardTransientPhoto(), [discardTransientPhoto])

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
        setError({ field: 'year', message: 'El año debe estar entre 1980 y 2100.' })
        return
      }
      year = Number.parseInt(trimmedYear, 10)
      if (!Number.isInteger(year) || year < 1980 || year > 2100) {
        setError({ field: 'year', message: 'El año debe estar entre 1980 y 2100.' })
        return
      }
    }
    const trimmedCc = engineCcText.trim()
    let engineCc: number | undefined
    if (trimmedCc !== '') {
      if (!/^\d+$/.test(trimmedCc)) {
        setError({ field: 'cc', message: 'El cilindraje no es válido.' })
        return
      }
      engineCc = Number.parseInt(trimmedCc, 10)
      if (!Number.isFinite(engineCc) || engineCc <= 0 || engineCc > 10000) {
        setError({ field: 'cc', message: 'El cilindraje no es válido.' })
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
      setError({
        field: 'purchase',
        message: 'La fecha de compra debe tener el formato AAAA-MM-DD.',
      })
      return
    }
    if (licenseExpiry !== '' && !isValidISODateInput(licenseExpiry)) {
      setError({
        field: 'license',
        message: 'La fecha de vencimiento de la licencia debe tener el formato AAAA-MM-DD.',
      })
      return
    }

    savingRef.current = true
    const result = upsertVehicle({
      ...(existing !== undefined ? { id: existing.id } : {}),
      kind,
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
      setError({ field: 'vehicle', message: result.error })
      return
    }
    if (existing?.photoFileName !== undefined && existing.photoFileName !== photoFileName) {
      void deletePocketQrFile(existing.photoFileName)
    }
    savedRef.current = true
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  const labels = vehicleLabels(kind)
  const calendarValue = calendarField === 'license' ? licenseExpiry : purchaseDate
  const hasPhoto = photoFileName !== undefined && photoFileName !== ''
  const previewPlate = normalizePlate(plate)

  return (
    <SheetFormLayout
      title={
        inCalendar
          ? 'Elegir fecha'
          : existing !== undefined
            ? labels.yourVehicle
            : labels.registerTitle
      }
      subtitle={
        inCalendar
          ? undefined
          : existing !== undefined
            ? `Ajusta los datos ${labels.ofThe}.`
            : `Cuéntanos lo básico ${labels.ofThe} y luego agrega sus gastos.`
      }
      onClose={close}
      recovery={!inCalendar && recovery}
      leftAction={
        inCalendar ? (
          <SheetBackButton label={`Volver ${labels.toThe}`} onPress={returnToForm} />
        ) : undefined
      }
      footer={
        inCalendar ? undefined : (
          <View layout={{ gap: spacing.sm }}>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button title="Cancelar" variant="secondary" layout={{ flex: 1 }} onPress={close} />
              <Button
                title={existing !== undefined ? 'Guardar cambios' : 'Guardar'}
                variant="primary"
                layout={{ flex: 1 }}
                onPress={handleSave}
                disabled={pickingPhoto}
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
            if (calendarField) clearError(calendarField)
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
                  name={kind === 'carro' ? 'car' : 'moto'}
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
            {photoFileName && photoFileName !== existingPhotoRef.current ? (
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Si descartas los cambios, se eliminará la foto nueva.
              </Text>
            ) : null}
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
            <FormChapter title={labels.dataTitle} />
            <SegmentedControl<VehicleKind>
              fullWidth
              variant="inset"
              options={[
                { value: 'moto', label: 'Moto' },
                { value: 'carro', label: 'Carro' },
              ]}
              value={kind}
              onChange={setKind}
            />
            {error?.field === 'vehicle' ? (
              <Text {...typography.bodySm} color={colors.error}>
                {error.message}
              </Text>
            ) : null}
            <TextField
              label="Nombre"
              value={alias}
              onChangeText={setAlias}
              placeholder={labels.namePlaceholder}
            />
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <TextField
                label="Marca"
                value={brand}
                onChangeText={setBrand}
                placeholder={labels.brandPlaceholder}
                layout={{ flex: 1 }}
              />
              <TextField
                label="Modelo"
                value={model}
                onChangeText={setModel}
                placeholder={labels.modelPlaceholder}
                layout={{ flex: 1 }}
              />
            </View>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <View layout={{ flex: 1, gap: spacing.xs }}>
                <TextField
                  label="Placa"
                  value={plate}
                  onChangeText={setPlate}
                  placeholder={labels.platePlaceholder}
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
                error={error?.field === 'year' ? error.message : undefined}
                onChangeText={(v) => {
                  clearError('year')
                  setYearText(v)
                }}
                keyboardType="numeric"
                placeholder="Ej. 2022"
                layout={{ flex: 1 }}
              />
            </View>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <TextField
                label="Cilindraje cc"
                value={engineCcText}
                error={error?.field === 'cc' ? error.message : undefined}
                onChangeText={(v) => {
                  clearError('cc')
                  setEngineCcText(v)
                }}
                keyboardType="numeric"
                placeholder={labels.ccPlaceholder}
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
            <FormChapter title="Fechas (opcional)" />
            <MovementDateField
              label="Fecha de compra (opcional)"
              value={purchaseDate}
              placeholder="Sin fecha de compra"
              error={error?.field === 'purchase' ? error.message : undefined}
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
              error={error?.field === 'license' ? error.message : undefined}
              hint="Solo informativo. No crea ningún gasto."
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
