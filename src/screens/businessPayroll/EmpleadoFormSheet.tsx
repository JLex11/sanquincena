import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  DangerAction,
  SegmentedControl,
  type SegmentedOption,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { calculateEmployeePeriodPay } from '../../domain/businessPayroll/calculate'
import { employeePeriodForDate } from '../../domain/businessPayroll/periods'
import {
  ARL_LABELS,
  type ArlRiskClass,
  type Employee,
  type EmployeeContractKind,
  type EmployeePayFrequency,
  getBusinessPayrollState,
} from '../../domain/businessPayroll/types'
import { formatCOP } from '../../domain/format'
import { resolvePayrollParameters } from '../../domain/payroll/parameters'
import { activePockets, OPERATING_POCKET_ID } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialPreferences,
  useFinancialState,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

export interface EmpleadoFormSheetProps {
  navigation: StackNavigationProp<RootStackParamList, 'EmpleadoFormSheet'>
  route: ScreenRouteProp<RootStackParamList, 'EmpleadoFormSheet'>
}

const CONTRACT_OPTIONS: ReadonlyArray<SegmentedOption<EmployeeContractKind>> = [
  { value: 'labor', label: 'Laboral' },
  { value: 'contractor', label: 'Contratista' },
]

const FREQUENCY_OPTIONS: ReadonlyArray<SegmentedOption<EmployeePayFrequency>> = [
  { value: 'semimonthly', label: 'Quincenal' },
  { value: 'biweekly', label: '14 días' },
  { value: 'monthly', label: 'Mensual' },
  { value: 'weekly', label: 'Semanal' },
]

const TRANSPORT_OPTIONS: ReadonlyArray<SegmentedOption<'auto' | 'none'>> = [
  { value: 'auto', label: 'Automático' },
  { value: 'none', label: 'Ninguno' },
]

const ARL_OPTIONS: ReadonlyArray<SegmentedOption<StringArl>> = [
  { value: '1', label: 'I' },
  { value: '2', label: 'II' },
  { value: '3', label: 'III' },
  { value: '4', label: 'IV' },
  { value: '5', label: 'V' },
]
type StringArl = '1' | '2' | '3' | '4' | '5'

export function EmpleadoFormSheet({ navigation, route }: EmpleadoFormSheetProps) {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  const { upsertEmployee, archiveEmployee } = useFinancialActions()
  const { colors, spacing, typography, fonts } = useTheme()

  const employeeId = route.params?.employeeId
  const existing = useMemo(
    () => state.businessPayroll?.employees.find((emp) => emp.id === employeeId),
    [state.businessPayroll?.employees, employeeId],
  )

  const pockets = useMemo(() => activePockets(state), [state])
  const defaultPayDays =
    preferences.payCycleDays && preferences.payCycleDays.length > 0
      ? preferences.payCycleDays
      : [15, 30]

  const [name, setName] = useState(existing?.name ?? '')
  const [role, setRole] = useState(existing?.role ?? '')
  const [contractKind, setContractKind] = useState<EmployeeContractKind>(
    existing?.contractKind ?? 'labor',
  )
  const [monthlySalary, setMonthlySalary] = useState(existing?.monthlySalary ?? 0)
  const [payFrequency, setPayFrequency] = useState<EmployeePayFrequency>(
    existing?.payFrequency ?? 'semimonthly',
  )
  const [pocketId, setPocketId] = useState(existing?.pocketId ?? OPERATING_POCKET_ID)
  const [transportMode, setTransportMode] = useState<'auto' | 'none'>(
    existing?.transportAllowanceMode === 'none' ? 'none' : 'auto',
  )
  const [arlRisk, setArlRisk] = useState<StringArl>(
    String(existing?.arlRiskClass ?? 1) as StringArl,
  )
  const [error, setError] = useState<string | undefined>()

  const isLabor = contractKind === 'labor'

  const resolvedPayDays = useMemo(() => {
    const keepExistingPayDays =
      existing !== undefined &&
      existing.payFrequency === payFrequency &&
      existing.payDays !== undefined &&
      existing.payDays.length > 0
    return keepExistingPayDays
      ? existing.payDays
      : payFrequency === 'monthly'
        ? [defaultPayDays[0] ?? 30]
        : payFrequency === 'semimonthly'
          ? defaultPayDays.length >= 2
            ? [defaultPayDays[0]!, defaultPayDays[1]!]
            : [15, 30]
          : undefined
  }, [existing, payFrequency, defaultPayDays])

  const livePreview = useMemo(() => {
    if (monthlySalary <= 0) return null
    const year = Number.parseInt(todayISO.slice(0, 4), 10) || 2026
    const { parameters } = resolvePayrollParameters(year, state.payroll?.parametersOverrides)
    const payrollSettings = getBusinessPayrollState(state).settings
    const draftEmployee: Employee = {
      id: existing?.id ?? 'preview',
      name: name.trim() || 'Persona',
      contractKind,
      monthlySalary,
      payFrequency,
      ...(resolvedPayDays ? { payDays: resolvedPayDays } : {}),
      startDateISO: existing?.startDateISO ?? todayISO,
      transportAllowanceMode: isLabor ? transportMode : 'none',
      arlRiskClass: Number(arlRisk) as ArlRiskClass,
      pocketId,
      active: true,
      createdAtISO: existing?.createdAtISO ?? todayISO,
      updatedAtISO: existing?.updatedAtISO ?? todayISO,
    }
    const period = employeePeriodForDate(draftEmployee, todayISO)
    const breakdown = calculateEmployeePeriodPay(
      draftEmployee,
      period,
      [],
      parameters,
      payrollSettings,
    )
    const employerMonthlyCost =
      monthlySalary + breakdown.monthlyTransportAllowance + breakdown.employerPila.total
    const unitLabel =
      payFrequency === 'weekly'
        ? 'semana'
        : payFrequency === 'biweekly'
          ? '14 días'
          : payFrequency === 'semimonthly'
            ? 'quincena'
            : 'mes'
    return {
      netPay: breakdown.netPay,
      unitLabel,
      employerMonthlyCost,
    }
  }, [
    monthlySalary,
    todayISO,
    state,
    existing,
    name,
    contractKind,
    payFrequency,
    resolvedPayDays,
    isLabor,
    transportMode,
    arlRisk,
    pocketId,
  ])

  const save = () => {
    const result = upsertEmployee({
      id: existing?.id,
      name,
      role: role.trim() || undefined,
      contractKind,
      monthlySalary,
      payFrequency,
      ...(resolvedPayDays ? { payDays: resolvedPayDays } : {}),
      startDateISO: existing?.startDateISO ?? todayISO,
      transportAllowanceMode: isLabor ? transportMode : 'none',
      arlRiskClass: Number(arlRisk) as ArlRiskClass,
      pocketId,
    })
    if (!result.ok) {
      setError(result.error)
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={existing ? 'Editar persona' : 'Agregar persona'}
      onClose={() => navigation.goBack()}
      footerPlacement="fixed"
      footer={
        <Button
          title={existing ? 'Guardar cambios' : 'Agregar al equipo'}
          fullWidth
          onPress={save}
        />
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <TextField
          label="Nombre"
          placeholder="Ej. Carlos Pérez"
          value={name}
          onChangeText={(value) => {
            setName(value)
            setError(undefined)
          }}
        />
        <TextField
          label="Cargo (opcional)"
          placeholder="Ej. Panadero, Auxiliar"
          value={role}
          onChangeText={setRole}
        />
        <View layout={{ gap: spacing.xs }}>
          <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
            Tipo de vinculación
          </Text>
          <SegmentedControl<EmployeeContractKind>
            variant="tonal"
            options={CONTRACT_OPTIONS}
            value={contractKind}
            onChange={setContractKind}
            fullWidth
          />
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {isLabor
              ? 'Aplica auxilio de transporte (≤ 2 SMMLV), salud, pensión y PILA patronal.'
              : 'Honorarios sin auxilio de transporte, PILA ni provisiones de prestaciones.'}
          </Text>
        </View>
        <MoneyInput
          label={isLabor ? 'Salario mensual pactado' : 'Honorarios mensuales pactados'}
          value={monthlySalary}
          onChangeValue={(value) => {
            setMonthlySalary(value)
            setError(undefined)
          }}
        />
        <View layout={{ gap: spacing.xs }}>
          <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
            Frecuencia de pago
          </Text>
          <SegmentedControl<EmployeePayFrequency>
            variant="tonal"
            options={FREQUENCY_OPTIONS}
            value={payFrequency}
            onChange={setPayFrequency}
            fullWidth
          />
        </View>
        {pockets.length > 1 ? (
          <View layout={{ gap: spacing.xs }}>
            <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
              Cuenta de pago
            </Text>
            <SegmentedControl<string>
              variant="tonal"
              options={pockets.slice(0, 3).map((pocket) => ({
                value: pocket.id,
                label: pocket.name,
              }))}
              value={pocketId}
              onChange={setPocketId}
              fullWidth
            />
          </View>
        ) : null}
        {livePreview ? (
          <Card variant="container" padding={spacing.md}>
            <View layout={{ gap: spacing.xxs }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {`Pago estimado / ${livePreview.unitLabel}`}
                </Text>
                <Text {...typography.titleMd} color={colors.onSurface} font={fonts.tabularBold}>
                  {formatCOP(livePreview.netPay)}
                </Text>
              </View>
              {isLabor ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {`Costo empresa aprox. ${formatCOP(livePreview.employerMonthlyCost)}/mes (incluye PILA)`}
                </Text>
              ) : null}
            </View>
          </Card>
        ) : null}
        {isLabor ? (
          <AdvancedOptions
            title="Opciones laborales"
            summary={`${transportMode === 'auto' ? 'Auxilio automático' : 'Sin auxilio'} · Riesgo ${arlRisk}`}
          >
            <View layout={{ gap: spacing.xs }}>
              <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
                Auxilio de transporte
              </Text>
              <SegmentedControl<'auto' | 'none'>
                variant="tonal"
                options={TRANSPORT_OPTIONS}
                value={transportMode}
                onChange={setTransportMode}
                fullWidth
              />
            </View>
            <View layout={{ gap: spacing.xs }}>
              <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
                Riesgo ARL · {ARL_LABELS[Number(arlRisk) as ArlRiskClass]}
              </Text>
              <SegmentedControl<StringArl>
                variant="tonal"
                options={ARL_OPTIONS}
                value={arlRisk}
                onChange={setArlRisk}
                fullWidth
              />
            </View>
          </AdvancedOptions>
        ) : null}
        {error ? (
          <Text {...typography.bodySm} color={colors.error}>
            {error}
          </Text>
        ) : null}
        {existing ? (
          <DangerAction
            title="Archivar persona"
            onConfirm={() => {
              archiveEmployee(existing.id)
              navigation.goBack()
            }}
          />
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
