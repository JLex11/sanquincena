import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
  isValidISODateInput,
  SheetFormLayout,
  sanitizeDayInput,
  TextField,
} from '../../components/ui'
import { clampDayOfMonth, formatSpanishDate } from '../../domain/format'
import {
  getVehicleExpensePreset,
  VEHICLE_EXPENSE_PRESETS,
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
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'

export function MotoGastoSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoGastoSheet'>>()
  const route = useRoute<ScreenRouteProp<PlanStackParamList, 'MotoGastoSheet'>>()
  const vehicle = useActiveVehicle()
  const state = useFinancialState()
  const { upsertRule } = useFinancialActions()
  const savingRef = useRef(false)
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()

  const [selectedPresetId, setSelectedPresetId] = useState<VehiclePresetId>(
    route.params?.presetId ?? 'soat',
  )
  const [amount, setAmount] = useState(0)
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [dayOfMonthText, setDayOfMonthText] = useState('20')
  const [error, setError] = useState<string | null>(null)
  const [inCalendar, setInCalendar] = useState(false)
  const [, setCalendarRevision] = useState(0)

  const preset = getVehicleExpensePreset(selectedPresetId) ?? VEHICLE_EXPENSE_PRESETS[0]!
  const duplicateRule =
    vehicle !== undefined
      ? state.rules.find(
          (rule) =>
            rule.active &&
            rule.vehicleId === vehicle.id &&
            rule.vehicleExpenseKind === preset.expenseKind &&
            rule.frequency === preset.frequency,
        )
      : undefined

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: inCalendar ? () => setInCalendar(false) : undefined,
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [inCalendar, navigation])

  if (vehicle === undefined) {
    return (
      <SheetFormLayout
        title="Gasto de la moto"
        subtitle="Primero registra tu moto para agregar sus gastos."
        onClose={() => navigation.goBack()}
        footer={<Button title="Volver" variant="primary" onPress={() => navigation.goBack()} />}
      >
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
        >
          Primero registra tu moto
        </Text>
      </SheetFormLayout>
    )
  }

  const handleSave = () => {
    if (savingRef.current) return
    setError(null)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('El monto debe ser mayor a $0.')
      return
    }

    let startDateISO: string
    if (preset.documentDue) {
      if (!isValidISODateInput(dueDate)) {
        setError('Elige cuándo vence la próxima vez.')
        return
      }
      startDateISO = dueDate
    } else {
      const day = Number.parseInt(dayOfMonthText.trim(), 10)
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        setError('El día del mes debe estar entre 1 y 31.')
        return
      }
      let year = Number(todayISO.slice(0, 4))
      let month = Number(todayISO.slice(5, 7))
      startDateISO = clampDayOfMonth(year, month, day)
      // Anchor on the next occurrence: a day already past this month would
      // create this month's estimate as already overdue.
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
    upsertRule({ ...draft })
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={inCalendar ? 'Elegir fecha' : 'Gasto de la moto'}
      subtitle={
        inCalendar ? undefined : `${vehicle.alias} · Elige el tipo y cuánto necesitas apartar.`
      }
      onClose={() => (inCalendar ? setInCalendar(false) : navigation.goBack())}
      rightAction={
        inCalendar ? (
          <BackToMovement label="Volver al gasto" onPress={() => setInCalendar(false)} />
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
            setInCalendar(false)
          }}
        />
      ) : (
        <View layout={{ gap: spacing.lg }}>
          <View layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Tipo de gasto
            </Text>
            {VEHICLE_EXPENSE_PRESETS.map((item) => {
              const selected = item.id === preset.id
              return (
                <Card
                  key={item.id}
                  variant={selected ? 'container' : 'surface'}
                  padding={spacing.md}
                  layout={{ gap: spacing.xxs }}
                  accessibilityLabel={`${item.label}. ${item.detail}${selected ? ', seleccionado' : ''}`}
                  onPress={() => setSelectedPresetId(item.id)}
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
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                      layout={{ flex: 1 }}
                    >
                      {item.label}
                    </Text>
                    {selected ? <Badge label="Seleccionado" tone="primary" size="sm" /> : null}
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {item.detail}
                  </Text>
                </Card>
              )
            })}
          </View>

          <MoneyInput label="Monto" value={amount} onChangeValue={setAmount} />

          <TextField
            label="Título (opcional)"
            value={title}
            onChangeText={setTitle}
            placeholder={preset.defaultTitle}
          />

          {preset.documentDue ? (
            <MovementDateField
              label="¿Cuándo vence la próxima vez?"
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
              onChangeText={(text) => setDayOfMonthText(sanitizeDayInput(text))}
              keyboardType="numeric"
              placeholder="20"
            />
          )}

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {preset.documentDue
              ? 'Se repetirá cada año en esta fecha.'
              : 'Quedará como estimado mensual de tu moto.'}
          </Text>
          {duplicateRule !== undefined ? (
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
