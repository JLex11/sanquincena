import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  type FieldQuickAction,
  formatIsoDateBeforeChange,
  isValidISODateInput,
  SegmentedControl,
  SelectField,
  type SelectOption,
  SheetFormLayout,
  sanitizeDayInput,
  TextField,
} from '../../components/ui'
import type { MovementDraft } from '../../domain/chat/types'
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { useTheme } from '../../theme/tokens'

export interface MovimientoFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'MovimientoFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'MovimientoFormSheet'>
}

interface FormErrors {
  title?: string
  amount?: string
  start?: string
  day?: string
  end?: string
}

const FREQUENCY_OPTIONS: ReadonlyArray<SelectOption<MovementFrequency>> = [
  { value: 'once', label: 'Único', detail: 'Una sola vez' },
  { value: 'monthly', label: 'Mensual', detail: 'Cada mes' },
  { value: 'semiannual', label: 'Semestral', detail: 'Cada 6 meses' },
  { value: 'monthly_buffer', label: 'Colchón mensual', detail: 'Gasto variable' },
]

export function MovimientoFormSheet({ navigation, route }: MovimientoFormSheetProps) {
  const { state, todayISO, upsertRule, deleteRule } = useFinancialStore()
  const { colors, spacing, typography } = useTheme()
  const existing = state.rules.find((item) => item.id === route.params?.ruleId)
  const draft: MovementDraft | undefined = route.params?.draft
  const initial = existing ?? draft

  const [title, setTitle] = useState(initial?.title ?? '')
  const [amount, setAmount] = useState(initial?.amount ?? 0)
  const [kind, setKind] = useState<MovementKind>(initial?.kind ?? 'expense')
  const [frequency, setFrequency] = useState<MovementFrequency>(initial?.frequency ?? 'once')
  const [pocketId, setPocketId] = useState<PocketId>(initial?.pocketId ?? 'operating')
  const [start, setStart] = useState(initial?.startDateISO ?? todayISO)
  const [end, setEnd] = useState(existing?.endDateISO ?? '')
  const [day, setDay] = useState(
    String(initial?.dayOfMonth ?? Number((initial?.startDateISO ?? todayISO).slice(8, 10))),
  )
  const [dayEditedManually, setDayEditedManually] = useState(
    Boolean(existing) || draft?.dayOfMonth !== undefined,
  )
  const [category, setCategory] = useState(initial?.category ?? '')
  const [errors, setErrors] = useState<FormErrors>({})
  const [confirmDelete, setConfirmDelete] = useState(false)

  const handleBeforeDateChange = useCallback(
    (edit: { text: string; proposedText: string }) =>
      formatIsoDateBeforeChange(edit.text, edit.proposedText),
    [],
  )

  const handleBeforeDayChange = useCallback(
    (edit: { proposedText: string }) => sanitizeDayInput(edit.proposedText),
    [],
  )

  const handleStartChange = useCallback(
    (nextStart: string) => {
      setStart(nextStart)
      if (errors.start) setErrors((prev) => ({ ...prev, start: undefined }))
      if (!dayEditedManually && isValidISODateInput(nextStart)) {
        const parsedDay = Number(nextStart.slice(8, 10))
        if (parsedDay >= 1 && parsedDay <= 31) {
          setDay(String(parsedDay))
        }
      }
    },
    [dayEditedManually, errors.start],
  )

  const startQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(() => {
    const yearMonth = todayISO.slice(0, 7)
    const day1 = `${yearMonth}-01`
    const day15 = `${yearMonth}-15`
    return [
      {
        label: 'Hoy',
        active: start === todayISO,
        onPress: () => handleStartChange(todayISO),
      },
      {
        label: 'Día 1',
        active: start === day1,
        onPress: () => handleStartChange(day1),
      },
      {
        label: 'Día 15',
        active: start === day15,
        onPress: () => handleStartChange(day15),
      },
    ]
  }, [handleStartChange, start, todayISO])

  const dayQuickActions: ReadonlyArray<FieldQuickAction> = useMemo(
    () => [
      {
        label: '1',
        active: day === '1',
        onPress: () => {
          setDay('1')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
      {
        label: '15',
        active: day === '15',
        onPress: () => {
          setDay('15')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
      {
        label: '30',
        active: day === '30',
        onPress: () => {
          setDay('30')
          setDayEditedManually(true)
          setErrors((prev) => ({ ...prev, day: undefined }))
        },
      },
    ],
    [day],
  )

  const startDay = Number(start.slice(8, 10))
  const dayDiffers = frequency !== 'once' && Number(day) !== startDay
  const advancedCount = [
    frequency !== 'once' && end !== '',
    pocketId !== 'operating',
    category.trim() !== '',
    dayDiffers,
  ].filter(Boolean).length
  const advancedSummary =
    advancedCount > 0 ? `${advancedCount} ajustada${advancedCount === 1 ? '' : 's'}` : undefined
  const advancedOpenWhen = Boolean(errors.day || errors.end)

  const save = () => {
    const nextErrors: FormErrors = {}
    const trimmedTitle = title.trim()
    if (trimmedTitle.length === 0) {
      nextErrors.title = 'Ingresa un nombre para el movimiento.'
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      nextErrors.amount = 'El monto debe ser mayor a $0.'
    }
    if (!isValidISODateInput(start)) {
      nextErrors.start = 'Ingresa una fecha inicial válida (AAAA-MM-DD).'
    }
    if (
      frequency !== 'once' &&
      end !== '' &&
      (!isValidISODateInput(end) || (isValidISODateInput(start) && end < start))
    ) {
      nextErrors.end = 'Usa AAAA-MM-DD y asegúrate de que sea posterior a la inicial.'
    }
    const dayNumber = Number(day)
    if (frequency !== 'once' && (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31)) {
      nextErrors.day = 'El día del mes debe estar entre 1 y 31.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    const originalMonth = Number(start.slice(5, 7))
    const preserveMonths =
      existing?.frequency === 'semiannual' &&
      existing.startDateISO.slice(5, 7) === start.slice(5, 7)
        ? existing.semiannualMonths
        : undefined

    upsertRule({
      ...(existing ? { id: existing.id } : {}),
      title: trimmedTitle,
      amount,
      kind,
      frequency,
      pocketId,
      startDateISO: start,
      ...(frequency !== 'once' && end ? { endDateISO: end } : {}),
      ...(frequency !== 'once' ? { dayOfMonth: dayNumber } : {}),
      ...(frequency === 'semiannual'
        ? {
            semiannualMonths: preserveMonths ?? [originalMonth, ((originalMonth + 5) % 12) + 1],
          }
        : {}),
      category: category.trim(),
    })
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={existing ? 'Editar movimiento' : 'Nuevo movimiento'}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Cancelar"
            variant="secondary"
            layout={{ flex: 1 }}
            onPress={() => navigation.goBack()}
          />
          <Button
            title={existing ? 'Guardar cambios' : 'Guardar'}
            variant="primary"
            layout={{ flex: 1 }}
            onPress={save}
          />
        </View>
      }
    >
      <TextField
        label="Nombre"
        value={title}
        placeholder="Ej. Arriendo o salario"
        onChangeText={(nextText) => {
          setTitle(nextText)
          if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }))
        }}
        error={errors.title}
      />

      <SegmentedControl<MovementKind>
        options={[
          { value: 'income', label: 'Ingreso' },
          { value: 'expense', label: 'Gasto' },
        ]}
        value={kind}
        onChange={setKind}
        fullWidth
      />

      <MoneyInput
        label="Monto"
        value={amount}
        onChangeValue={(value) => {
          setAmount(value)
          if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }))
        }}
        error={errors.amount}
      />

      <SelectField<MovementFrequency>
        label="Frecuencia"
        options={FREQUENCY_OPTIONS}
        value={frequency}
        onChange={setFrequency}
        hint={
          frequency === 'semiannual'
            ? 'Se repite en el mes inicial y seis meses después.'
            : undefined
        }
      />

      <TextField
        label="Fecha inicial"
        value={start}
        placeholder="AAAA-MM-DD"
        accessibilityLabel="Fecha inicial, AAAA-MM-DD"
        onBeforeTextChange={handleBeforeDateChange}
        onChangeText={handleStartChange}
        quickActions={startQuickActions}
        error={errors.start}
      />

      <AdvancedOptions
        defaultOpen={Boolean(existing && advancedCount > 0)}
        summary={advancedSummary}
        openWhen={advancedOpenWhen}
      >
        {frequency !== 'once' ? (
          <>
            <TextField
              label="Día del mes"
              value={day}
              placeholder="15"
              accessibilityLabel="Día del mes, entre 1 y 31"
              onBeforeTextChange={handleBeforeDayChange}
              onChangeText={(nextText) => {
                setDay(nextText)
                setDayEditedManually(true)
                if (errors.day) setErrors((prev) => ({ ...prev, day: undefined }))
              }}
              quickActions={dayQuickActions}
              error={errors.day}
            />
            <TextField
              label="Fecha final"
              value={end}
              placeholder="Sin fecha límite"
              accessibilityLabel="Fecha final opcional, AAAA-MM-DD"
              onBeforeTextChange={handleBeforeDateChange}
              onChangeText={(nextText) => {
                setEnd(nextText)
                if (errors.end) setErrors((prev) => ({ ...prev, end: undefined }))
              }}
              error={errors.end}
            />
          </>
        ) : null}

        <View layout={{ gap: spacing.xs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.labelMd.fontSize}
            lineHeight={typography.labelMd.lineHeight}
            fontWeight={typography.labelMd.fontWeight}
          >
            Bolsillo
          </Text>
          <SegmentedControl<PocketId>
            options={[
              { value: 'operating', label: 'Operativa' },
              { value: 'remunerated', label: 'Remunerado' },
            ]}
            value={pocketId}
            onChange={setPocketId}
            fullWidth
          />
        </View>

        <TextField
          label="Categoría"
          value={category}
          placeholder="Ej. Hogar, Nómina, Servicios"
          onChangeText={setCategory}
        />
      </AdvancedOptions>

      {existing ? (
        <View layout={{ gap: spacing.xs }}>
          {confirmDelete ? (
            <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onWarningContainer}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Se eliminarán también las excepciones y marcas de este movimiento.
              </Text>
              <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button
                  title="Cancelar"
                  variant="secondary"
                  size="sm"
                  layout={{ flex: 1 }}
                  onPress={() => setConfirmDelete(false)}
                />
                <Button
                  title="Confirmar eliminación"
                  variant="destructive"
                  size="sm"
                  layout={{ flex: 1 }}
                  onPress={() => {
                    deleteRule(existing.id)
                    navigation.goBack()
                  }}
                />
              </View>
            </Card>
          ) : (
            <Button
              title="Eliminar movimiento"
              variant="destructive"
              fullWidth
              onPress={() => setConfirmDelete(true)}
            />
          )}
        </View>
      ) : null}
    </SheetFormLayout>
  )
}
