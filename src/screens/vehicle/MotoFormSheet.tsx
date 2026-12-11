import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef, useState } from 'react'
import { Button, isValidISODateInput, SheetFormLayout, TextField } from '../../components/ui'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useActiveVehicle, useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'

type CalendarField = 'purchase' | 'license'

export function MotoFormSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoFormSheet'>>()
  const existing = useActiveVehicle()
  const { upsertVehicle } = useFinancialActions()
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()

  const [alias, setAlias] = useState(existing?.alias ?? '')
  const [brand, setBrand] = useState(existing?.brand ?? '')
  const [model, setModel] = useState(existing?.model ?? '')
  const [yearText, setYearText] = useState(existing?.year?.toString() ?? '')
  const [plate, setPlate] = useState(existing?.plate ?? '')
  const [engineCcText, setEngineCcText] = useState(existing?.engineCc?.toString() ?? '')
  const [color, setColor] = useState(existing?.color ?? '')
  const [purchaseDate, setPurchaseDate] = useState(existing?.purchaseDateISO ?? '')
  const [licenseExpiry, setLicenseExpiry] = useState(existing?.licenseExpiryISO ?? '')
  const [error, setError] = useState<string | null>(null)
  const [calendarField, setCalendarField] = useState<CalendarField | null>(null)
  const [openDateActions, setOpenDateActions] = useState<CalendarField | null>(null)
  const [, setCalendarRevision] = useState(0)

  const inCalendar = calendarField !== null

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: calendarField === null ? undefined : () => setCalendarField(null),
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [calendarField, navigation])

  const savingRef = useRef(false)

  const handleSave = () => {
    if (savingRef.current) return
    setError(null)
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
    navigation.goBack()
  }

  const calendarValue = calendarField === 'license' ? licenseExpiry : purchaseDate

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
      onClose={() => (inCalendar ? setCalendarField(null) : navigation.goBack())}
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
                onPress={() => navigation.goBack()}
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
          <TextField
            label="Nombre"
            value={alias}
            onChangeText={setAlias}
            placeholder="Ej. La Poderosa"
          />
          <TextField label="Marca" value={brand} onChangeText={setBrand} placeholder="Ej. Honda" />
          <TextField
            label="Modelo"
            value={model}
            onChangeText={setModel}
            placeholder="Ej. CB 160F"
          />
          <TextField
            label="Año"
            value={yearText}
            onChangeText={setYearText}
            keyboardType="numeric"
            placeholder="Ej. 2022"
          />
          <TextField label="Placa" value={plate} onChangeText={setPlate} placeholder="Ej. ABC12D" />
          <TextField
            label="Cilindraje cc"
            value={engineCcText}
            onChangeText={setEngineCcText}
            keyboardType="numeric"
            placeholder="Ej. 160"
          />
          <TextField label="Color" value={color} onChangeText={setColor} placeholder="Ej. Negro" />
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
      )}
    </SheetFormLayout>
  )
}
