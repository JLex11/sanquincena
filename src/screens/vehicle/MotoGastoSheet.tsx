import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  Card,
  FormChapter,
  isValidISODateInput,
  SegmentedControl,
  SheetBackButton,
  SheetFormLayout,
  sanitizeDayInput,
  TextField,
} from '../../components/ui'
import { clampDayOfMonth, formatCOP, formatSpanishDate } from '../../domain/format'
import {
  getVehicleExpensePreset,
  VEHICLE_EXPENSE_PRESETS,
  type VehicleExpensePreset,
  type VehiclePresetId,
  vehicleRuleDraft,
} from '../../domain/vehiclePresets'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useActiveVehicle,
  useFinancialActions,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetBack, useSheetDraft } from '../useSheetDraft'
import { SavingsLeadField, validLeadDays } from './SavingsLeadField'
import { vehicleLabels } from './vehicleCopy'

const PRESET_ICONS: Record<VehiclePresetId, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  impuesto: 'receipt',
  gasolina: 'fuel',
  mantenimiento: 'wrench',
  seguro: 'shield',
  parqueadero: 'receipt',
}

type SeguroFrequency = 'annual' | 'monthly'

export function MotoGastoSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoGastoSheet'>>()
  const route = useRoute<ScreenRouteProp<PlanStackParamList, 'MotoGastoSheet'>>()
  const vehicle = useActiveVehicle()
  const state = useFinancialState()
  const { upsertRule } = useFinancialActions()
  const savingRef = useRef(false)
  const todayISO = useTodayISO()
  const { colors, radii, spacing, typography } = useTheme()

  const [selectedPresetId, setSelectedPresetId] = useState<VehiclePresetId>(
    route.params?.presetId ?? 'soat',
  )
  const [seguroFrequency, setSeguroFrequency] = useState<SeguroFrequency>('annual')
  const [maintenance, setMaintenance] = useState<'estimate' | 'scheduled'>(
    route.params?.scheduled ? 'scheduled' : 'estimate',
  )
  const [leadDays, setLeadDays] = useState(String(route.params?.savingsLeadDays ?? 1))
  const [amount, setAmount] = useState(route.params?.amount ?? 0)
  const [title, setTitle] = useState(route.params?.title ?? '')
  const [dueDate, setDueDate] = useState('')
  const [dayOfMonthText, setDayOfMonthText] = useState('20')
  const [error, setError] = useState<'amount' | 'date' | 'day' | null>(null)
  const [inCalendar, setInCalendar] = useState(false)
  const [, setCalendarRevision] = useState(0)

  const preset = getVehicleExpensePreset(selectedPresetId) ?? VEHICLE_EXPENSE_PRESETS[0]!
  const isSeguroMonthly = preset.id === 'seguro' && seguroFrequency === 'monthly'
  const isScheduledMaintenance = preset.id === 'mantenimiento' && maintenance === 'scheduled'
  const programmed = preset.documentDue || isScheduledMaintenance
  const duplicateRule =
    vehicle !== undefined
      ? state.rules.find(
          (rule) =>
            rule.active &&
            rule.vehicleId === vehicle.id &&
            rule.vehicleExpenseKind === preset.expenseKind,
        )
      : undefined

  const labels = vehicleLabels(vehicle?.kind)
  const dueDay = isValidISODateInput(dueDate)
    ? Number.parseInt(dueDate.slice(8, 10), 10)
    : undefined
  const contextText = isScheduledMaintenance
    ? `Se registrará como un pago único. Podrás crear su meta de ahorro en ${labels.title}.`
    : preset.documentDue
      ? isSeguroMonthly
        ? dueDay !== undefined
          ? `Se repetirá cada mes el día ${dueDay}.`
          : 'Se repetirá cada mes el día de la fecha elegida.'
        : 'Se repetirá cada año en esta fecha.'
      : `Quedará como estimado mensual de ${labels.yourPossessive}.`

  const validDayOfMonth = (() => {
    const day = Number.parseInt(dayOfMonthText.trim(), 10)
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : undefined
  })()
  const hasValidAmount = Number.isFinite(amount) && amount > 0
  const liveSummary = (() => {
    if (programmed) {
      if (!hasValidAmount || !isValidISODateInput(dueDate)) {
        return 'Escribe el monto y la fecha para ver el resumen.'
      }
      const fecha = formatSpanishDate(dueDate, 'medium')
      if (isScheduledMaintenance)
        return `Programarás ${title.trim() || preset.label} por ${formatCOP(amount)} para el ${fecha}.`
      return `Registrarás ${title.trim() || preset.label} por ${formatCOP(amount)}. Vence el ${fecha} y se repetirá cada ${isSeguroMonthly ? 'mes' : 'año'}.`
    }
    if (!hasValidAmount || validDayOfMonth === undefined) {
      return 'Escribe el monto y la fecha para ver el resumen.'
    }
    return `Registrarás ${title.trim() || preset.label} por ${formatCOP(amount)} como estimado mensual el día ${validDayOfMonth}.`
  })()

  const presetRows: VehicleExpensePreset[][] = []
  for (let index = 0; index < VEHICLE_EXPENSE_PRESETS.length; index += 2) {
    presetRows.push(VEHICLE_EXPENSE_PRESETS.slice(index, index + 2))
  }

  const returnToForm = useCallback(() => setInCalendar(false), [])
  const calendarBack = inCalendar ? returnToForm : undefined
  const close = useSheetBack(navigation, calendarBack, calendarBack)
  const { recovery, clearDraft } = useSheetDraft(
    `vehicle-expense:${vehicle?.id}:${JSON.stringify(route.params)}`,
    {
      selectedPresetId,
      seguroFrequency,
      maintenance,
      leadDays,
      amount,
      title,
      dueDate,
      dayOfMonthText,
    },
    (saved) => {
      setSelectedPresetId(saved.selectedPresetId)
      setSeguroFrequency(saved.seguroFrequency)
      setMaintenance(saved.maintenance)
      setLeadDays(saved.leadDays)
      setAmount(saved.amount)
      setTitle(saved.title)
      setDueDate(saved.dueDate)
      setDayOfMonthText(saved.dayOfMonthText)
      setError(null)
    },
  )

  if (vehicle === undefined) {
    return (
      <SheetFormLayout
        title="Gasto del vehículo"
        subtitle="Primero registra tu moto o carro para agregar sus gastos."
        onClose={() => navigation.goBack()}
        footer={<Button title="Volver" variant="primary" onPress={() => navigation.goBack()} />}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Primero registra tu moto o carro
        </Text>
      </SheetFormLayout>
    )
  }

  const handleSave = () => {
    if (savingRef.current) return
    setError(null)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('amount')
      return
    }

    let startDateISO: string
    if (programmed) {
      if (!validLeadDays(leadDays)) return
      if (!isValidISODateInput(dueDate)) {
        setError('date')
        return
      }
      startDateISO = dueDate
    } else {
      const day = Number.parseInt(dayOfMonthText.trim(), 10)
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        setError('day')
        return
      }
      let year = Number(todayISO.slice(0, 4))
      let month = Number(todayISO.slice(5, 7))
      startDateISO = clampDayOfMonth(year, month, day)
      if (startDateISO < todayISO) {
        month += 1
        if (month > 12) {
          month = 1
          year += 1
        }
        startDateISO = clampDayOfMonth(year, month, day)
      }
    }

    savingRef.current = true
    const draft = vehicleRuleDraft({
      preset,
      vehicle,
      amount,
      startDateISO,
      ...(title.trim() !== '' ? { title: title.trim() } : {}),
    })
    upsertRule({
      ...draft,
      frequency: isScheduledMaintenance ? 'once' : isSeguroMonthly ? 'monthly' : draft.frequency,
      ...(programmed ? { savingsLeadDays: Number(leadDays) } : {}),
    })
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={inCalendar ? 'Elegir fecha' : labels.expenseTitle}
      subtitle={
        inCalendar ? undefined : `${vehicle.alias} · Elige el tipo y cuánto necesitas apartar.`
      }
      onClose={close}
      recovery={!inCalendar && recovery}
      leftAction={
        inCalendar ? <SheetBackButton label="Volver al gasto" onPress={returnToForm} /> : undefined
      }
      footer={
        inCalendar ? undefined : (
          <View layout={{ gap: spacing.sm }}>
            <Card variant="low" padding={spacing.md}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {liveSummary}
              </Text>
            </Card>
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button title="Cancelar" variant="secondary" layout={{ flex: 1 }} onPress={close} />
              <Button title="Guardar" variant="primary" layout={{ flex: 1 }} onPress={handleSave} />
            </View>
          </View>
        )
      }
    >
      {inCalendar ? (
        <MovementCalendar
          value={isValidISODateInput(dueDate) ? dueDate : todayISO}
          today={todayISO}
          onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
          onSelect={(date) => {
            setDueDate(date)
            if (error === 'date') setError(null)
            setInCalendar(false)
          }}
        />
      ) : (
        <View layout={{ gap: spacing.lg }}>
          <View layout={{ gap: spacing.sm }}>
            <FormChapter title="Tipo de gasto" />
            {presetRows.map((row) => (
              <View
                key={row.map((item) => item.id).join('-')}
                layout={{ flexDirection: 'row', gap: spacing.sm }}
              >
                {row.map((item) => {
                  const selected = item.id === preset.id
                  return (
                    <Card
                      key={item.id}
                      variant={selected ? 'container' : 'surface'}
                      padding={spacing.md}
                      layout={{ flex: 1 }}
                      accessibilityLabel={`${item.label}. ${item.detail}${selected ? ', seleccionado' : ''}`}
                      onPress={() => {
                        setSelectedPresetId(item.id)
                        if (error !== 'amount') setError(null)
                      }}
                    >
                      <View
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: spacing.sm,
                        }}
                      >
                        <View
                          layout={{
                            width: 32,
                            height: 32,
                            flexShrink: 0,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          style={{
                            background: selected
                              ? colors.primaryContainer
                              : colors.surfaceContainerLow,
                            cornerRadius: radii.full,
                          }}
                        >
                          <Icon
                            name={selected ? 'check' : PRESET_ICONS[item.id]}
                            resizeMode="contain"
                            layout={{ width: 18, height: 18 }}
                            style={{
                              tintColor: selected
                                ? colors.onPrimaryContainer
                                : colors.onSurfaceVariant,
                            }}
                          />
                        </View>
                        <Text
                          color={colors.onSurface}
                          fontSize={typography.titleMd.fontSize}
                          lineHeight={typography.titleMd.lineHeight}
                          fontWeight={typography.titleMd.fontWeight}
                          layout={{ flex: 1 }}
                        >
                          {item.id === 'tecno' ? 'Tecnomecánica' : item.label}
                        </Text>
                      </View>
                    </Card>
                  )
                })}
                {row.length === 1 ? <View layout={{ flex: 1 }} /> : null}
              </View>
            ))}
            {preset.id === 'mantenimiento' ? (
              <SegmentedControl
                options={[
                  { value: 'estimate', label: 'Estimado mensual' },
                  { value: 'scheduled', label: 'Programado' },
                ]}
                value={maintenance}
                onChange={(next) => {
                  setMaintenance(next)
                  if (error !== 'amount') setError(null)
                }}
                fullWidth
              />
            ) : null}
            {preset.id === 'seguro' ? (
              <SegmentedControl
                options={[
                  { value: 'annual', label: 'Anual' },
                  { value: 'monthly', label: 'Mensual' },
                ]}
                value={seguroFrequency}
                onChange={setSeguroFrequency}
                fullWidth
              />
            ) : null}
          </View>

          <FormChapter title="Monto y título" />
          <MoneyInput
            label="Monto *"
            value={amount}
            onChangeValue={(v) => {
              setAmount(v)
              if (error === 'amount') setError(null)
            }}
            error={error === 'amount' ? 'El monto debe ser mayor a $0.' : undefined}
          />

          <TextField
            label="Título (opcional)"
            value={title}
            onChangeText={setTitle}
            placeholder={preset.defaultTitle}
          />

          <FormChapter title="Periodicidad" />
          {programmed ? (
            <MovementDateField
              label={
                isScheduledMaintenance ? 'Fecha del mantenimiento' : '¿Cuándo vence la próxima vez?'
              }
              value={dueDate}
              placeholder="Elige la fecha de vencimiento"
              actions={[]}
              open={false}
              onToggle={() => {}}
              onCalendar={() => setInCalendar(true)}
            />
          ) : (
            <TextField
              label="Día del mes del estimado"
              value={dayOfMonthText}
              onChangeText={(text) => {
                setDayOfMonthText(sanitizeDayInput(text))
                if (error === 'day') setError(null)
              }}
              error={error === 'day' ? 'El día debe estar entre 1 y 31.' : undefined}
              keyboardType="numeric"
              placeholder="20"
            />
          )}
          {error === 'date' ? (
            <Text {...typography.bodySm} color={colors.error}>
              Elige la fecha del pago.
            </Text>
          ) : null}

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {contextText}
          </Text>
          {programmed ? (
            <SavingsLeadField value={leadDays} dueDate={dueDate} onChange={setLeadDays} />
          ) : null}
          {duplicateRule !== undefined && !isScheduledMaintenance ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {`Ya tienes ${preset.label} registrado para ${formatSpanishDate(duplicateRule.startDateISO, 'medium')}. Guardar creará otro.`}
            </Text>
          ) : null}
        </View>
      )}
    </SheetFormLayout>
  )
}
