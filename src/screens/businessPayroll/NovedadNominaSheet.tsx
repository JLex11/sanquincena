import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { PAYROLL_NOVELTY_LABELS, type PayrollNoveltyKind } from '../../domain/businessPayroll/types'
import { calculateOvertime, type HourKind, WEEKLY_SCHEDULES } from '../../domain/overtime'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

export interface NovedadNominaSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'NovedadNominaSheet'>
  route: ScreenRouteProp<RootStackParamList, 'NovedadNominaSheet'>
}

const ADDITION_OPTIONS: ReadonlyArray<SegmentedOption<PayrollNoveltyKind>> = [
  { value: 'overtime', label: 'Extra' },
  { value: 'bonus', label: 'Bono' },
  { value: 'commission', label: 'Comisión' },
]

const DEDUCTION_OPTIONS: ReadonlyArray<SegmentedOption<PayrollNoveltyKind>> = [
  { value: 'advance', label: 'Adelanto' },
  { value: 'deduction', label: 'Descuento' },
  { value: 'unpaid_leave', label: 'Día no lab.' },
]

type Polarity = 'add' | 'sub'
const POLARITY_OPTIONS: ReadonlyArray<SegmentedOption<Polarity>> = [
  { value: 'add', label: 'Suma' },
  { value: 'sub', label: 'Descuenta' },
]

type OvertimeOption = 'extra_day' | 'extra_night' | 'extra_sunday_day'
const OVERTIME_OPTIONS: ReadonlyArray<SegmentedOption<OvertimeOption>> = [
  { value: 'extra_day', label: 'Diurna' },
  { value: 'extra_night', label: 'Nocturna' },
  { value: 'extra_sunday_day', label: 'Dominical' },
]

export function NovedadNominaSheet({ navigation, route }: NovedadNominaSheetProps) {
  const { employeeId, periodKey } = route.params
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { addPayrollNovelty } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()

  const employee = useMemo(
    () => state.businessPayroll?.employees.find((emp) => emp.id === employeeId),
    [state.businessPayroll?.employees, employeeId],
  )

  const monthlyHours = useMemo(
    () => WEEKLY_SCHEDULES.find((s) => !s.sinceISO || todayISO >= s.sinceISO)?.monthlyHours ?? 210,
    [todayISO],
  )

  const [polarity, setPolarity] = useState<Polarity>('add')
  const [kind, setKind] = useState<PayrollNoveltyKind>('bonus')
  const [overtimeKind, setOvertimeKind] = useState<OvertimeOption>('extra_day')
  const [amount, setAmount] = useState(0)
  const [extraHoursInput, setExtraHoursInput] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | undefined>()

  const computeOvertimeTotal = (rawHours: string, hourKind: OvertimeOption) => {
    const hours = Number(rawHours.replace(',', '.'))
    if (!employee || !Number.isFinite(hours) || hours <= 0) return { hours: 0, total: 0 }
    const result = calculateOvertime({
      monthlySalary: employee.monthlySalary,
      monthlyHours,
      hours: { [hourKind]: hours } as Partial<Record<HourKind, number>>,
    })
    return { hours, total: result.total }
  }

  const handleOvertimeChange = (rawHours: string, hourKind: OvertimeOption) => {
    setExtraHoursInput(rawHours)
    setOvertimeKind(hourKind)
    const { total } = computeOvertimeTotal(rawHours, hourKind)
    if (total > 0) setAmount(total)
    setError(undefined)
  }

  const handlePolarityChange = (next: Polarity) => {
    setPolarity(next)
    setKind(next === 'add' ? 'bonus' : 'advance')
    setError(undefined)
  }

  const submittingRef = useRef(false)
  const save = () => {
    if (submittingRef.current) return
    submittingRef.current = true
    const { hours, total } = computeOvertimeTotal(extraHoursInput, overtimeKind)
    const result = addPayrollNovelty({
      employeeId,
      periodKey,
      kind,
      amount,
      note: note.trim() || undefined,
      ...(kind === 'overtime' && total > 0 ? { overtimeHours: { [overtimeKind]: hours } } : {}),
    })
    if (!result.ok) {
      submittingRef.current = false
      setError(result.error)
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={employee ? `Novedad · ${employee.name}` : 'Agregar novedad'}
      onClose={() => navigation.goBack()}
      footerPlacement="fixed"
      footer={
        <Button
          title={`Guardar ${PAYROLL_NOVELTY_LABELS[kind].toLowerCase()}`}
          fullWidth
          onPress={save}
        />
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <SegmentedControl<Polarity>
          variant="tonal"
          options={POLARITY_OPTIONS}
          value={polarity}
          onChange={handlePolarityChange}
          fullWidth
        />
        <SegmentedControl<PayrollNoveltyKind>
          variant="tonal"
          options={polarity === 'add' ? ADDITION_OPTIONS : DEDUCTION_OPTIONS}
          value={kind}
          onChange={(next) => {
            setKind(next)
            setError(undefined)
          }}
          fullWidth
        />
        {kind === 'overtime' && employee ? (
          <View layout={{ gap: spacing.xs }}>
            <SegmentedControl<OvertimeOption>
              variant="tonal"
              options={OVERTIME_OPTIONS}
              value={overtimeKind}
              onChange={(next) => handleOvertimeChange(extraHoursInput, next)}
              fullWidth
            />
            <TextField
              label="Cantidad de horas"
              placeholder="Ej. 4"
              keyboardType="numeric"
              value={extraHoursInput}
              onChangeText={(next) => handleOvertimeChange(next, overtimeKind)}
            />
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Cálculo legal según jornada vigente (puedes ajustarlo abajo).
            </Text>
          </View>
        ) : null}
        <MoneyInput
          label="Monto"
          value={amount}
          onChangeValue={(value) => {
            setAmount(value)
            setError(undefined)
          }}
        />
        <TextField
          label="Nota (opcional)"
          placeholder="Ej. Turno extra sábado"
          value={note}
          onChangeText={setNote}
        />
        {error ? (
          <Text {...typography.bodySm} color={colors.error}>
            {error}
          </Text>
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
