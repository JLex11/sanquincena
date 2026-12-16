import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  DangerAction,
  SegmentedControl,
  SelectField,
  SheetStepper,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { frequencyLabel } from '../../domain/frequency'
import { estimateGrossFromNet } from '../../domain/payroll/calculate'
import {
  describeSalarySource,
  salaryStartDate,
  sumSalarySources,
} from '../../domain/payroll/detect'
import {
  PAYROLL_PARAMETERS,
  resolvePayrollParameters,
  transportAllowanceFor,
} from '../../domain/payroll/parameters'
import type { PayrollParametersOverride } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetDraft } from '../useSheetDraft'

type SalaryMode = 'detected' | 'manual'
type SalaryInputMode = 'gross' | 'net'
type TransportMode = 'auto' | 'manual' | 'none'

function asNumber(value: number): string {
  return String(Math.round(value))
}

export function PayrollConfigSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PrestacionesConfigSheet'>>()
  const view = usePayrollView()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { savePayroll, syncPayrollSchedule, clearPayroll } = useFinancialActions()
  const { colors, spacing, typography, fonts } = useTheme()
  const firstRun = route.params?.firstRun === true
  const profile = view.profile
  const resolution = view.resolution
  const usingHistory = resolution?.usingHistory ?? false
  const historyEntries = resolution?.historyEntries ?? []
  const currentChange = resolution?.currentChange
  const year = todayISO.slice(0, 4)

  const initialSelected = profile?.salaryRuleIds.length
    ? profile.salaryRuleIds
    : view.selectedSources.map((source) => source.ruleId)
  const [salaryMode, setSalaryMode] = useState<SalaryMode>(
    profile?.salaryMode ?? (view.hasDetectedSalary ? 'detected' : 'manual'),
  )
  const [salaryInputMode, setSalaryInputMode] = useState<SalaryInputMode>(
    profile?.salaryInputMode ?? (view.hasDetectedSalary ? 'net' : 'gross'),
  )
  const [manualSalary, setManualSalary] = useState(
    profile?.manualMonthlySalary ?? view.detectedMonthly,
  )
  const [selectedRuleIds, setSelectedRuleIds] = useState<string[]>(initialSelected)
  const [employmentStartISO, setEmploymentStartISO] = useState(
    profile?.employmentStartISO ?? salaryStartDate(state.rules, initialSelected) ?? todayISO,
  )
  const [startSource, setStartSource] = useState<'salary' | 'manual'>(
    profile?.employmentStartSource ??
      (salaryStartDate(state.rules, initialSelected) !== undefined ? 'salary' : 'manual'),
  )
  const [variablePay, setVariablePay] = useState(profile?.variableMonthlyPay ?? 0)
  const [transportMode, setTransportMode] = useState<TransportMode>(
    profile?.transportAllowanceMode ?? 'auto',
  )
  const [manualTransport, setManualTransport] = useState(profile?.manualTransportAllowance ?? 0)
  const [withholding, setWithholding] = useState(profile?.monthlyWithholding ?? 0)
  const [vacationCarryover, setVacationCarryover] = useState(profile?.vacationCarryoverDays ?? 0)
  const [parametersOverrides, setParametersOverrides] = useState<
    Record<string, PayrollParametersOverride>
  >(profile?.parametersOverrides ?? {})
  const [schedule, setSchedule] = useState(
    profile?.schedule ?? {
      prima: true,
      intereses: true,
      cesantiasReminder: true,
      pocketId: 'operating',
    },
  )
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [error, setError] = useState<'source' | 'salary' | 'date' | 'transport' | 'save'>()
  const salaryRef = useRef<MoneyInputHandle | null>(null)
  const transportRef = useRef<MoneyInputHandle | null>(null)
  const { recovery, clearDraft } = useSheetDraft(
    `prestaciones:${year}:${usingHistory ? 'historial' : 'salario'}`,
    {
      salaryMode,
      salaryInputMode,
      manualSalary,
      selectedRuleIds,
      employmentStartISO,
      startSource,
      variablePay,
      transportMode,
      manualTransport,
      withholding,
      vacationCarryover,
      parametersOverrides,
      schedule,
    },
    (saved) => {
      setSalaryMode(saved.salaryMode)
      setSalaryInputMode(saved.salaryInputMode)
      setManualSalary(saved.manualSalary)
      setSelectedRuleIds(saved.selectedRuleIds)
      setEmploymentStartISO(saved.employmentStartISO)
      setStartSource(saved.startSource)
      setVariablePay(saved.variablePay)
      setTransportMode(saved.transportMode)
      setManualTransport(saved.manualTransport)
      setWithholding(saved.withholding)
      setVacationCarryover(saved.vacationCarryover)
      setParametersOverrides(saved.parametersOverrides)
      setSchedule(saved.schedule)
      setError(undefined)
    },
  )

  const selectedSources = useMemo(
    () => view.detectedSources.filter((source) => selectedRuleIds.includes(source.ruleId)),
    [view.detectedSources, selectedRuleIds],
  )
  const detectedMonthly = sumSalarySources(selectedSources)
  const detectedStart = salaryStartDate(state.rules, selectedRuleIds)
  const yearParameters = resolvePayrollParameters(Number(year), parametersOverrides).parameters
  const inputAmount = salaryMode === 'detected' ? detectedMonthly : manualSalary
  const effectiveInputAmount = usingHistory && resolution ? resolution.inputAmount : inputAmount
  const estimatedGross =
    salaryInputMode === 'net'
      ? estimateGrossFromNet({
          netAmount: effectiveInputAmount,
          variableMonthlyPay: variablePay,
          monthlyWithholding: withholding,
          parameters: yearParameters,
          transportAllowanceMode: transportMode,
          manualTransportAllowance: manualTransport,
        })
      : effectiveInputAmount
  const transportPreview =
    transportMode === 'auto'
      ? transportAllowanceFor(estimatedGross + variablePay, yearParameters)
      : transportMode === 'manual'
        ? manualTransport
        : 0
  const basePreview = estimatedGross + variablePay + transportPreview

  const pocketOptions = useMemo(
    () =>
      state.pockets
        .filter((pocket) => pocket.archived !== true)
        .map((pocket) => ({ value: pocket.id, label: pocket.name })),
    [state.pockets],
  )

  const toggleSource = (ruleId: string) => {
    setSalaryMode('detected')
    setSelectedRuleIds((current) =>
      salaryMode === 'manual'
        ? [ruleId]
        : current.includes(ruleId)
          ? current.filter((item) => item !== ruleId)
          : [...current, ruleId],
    )
    setError(undefined)
  }

  const updateParameter = (key: keyof PayrollParametersOverride, value: number) => {
    setParametersOverrides((current) => ({
      ...current,
      [year]: {
        ...current[year],
        [key]: value,
      },
    }))
  }

  const resetParameters = () => {
    setParametersOverrides((current) => {
      const next = { ...current }
      delete next[year]
      return next
    })
  }

  function validate(step: number) {
    if (step === 0 && (usingHistory || salaryMode === 'detected') && effectiveInputAmount <= 0) {
      setError('source')
      return false
    }
    if (step === 1 && effectiveInputAmount <= 0) {
      setError('salary')
      requestAnimationFrame(() => salaryRef.current?.focus())
      return false
    }
    if (step === 2) {
      if (!employmentStartISO || employmentStartISO > todayISO) {
        setError('date')
        return false
      }
      if (transportMode === 'manual' && manualTransport <= 0) {
        setError('transport')
        requestAnimationFrame(() => transportRef.current?.focus())
        return false
      }
    }
    return true
  }
  const save = () => {
    const saved = savePayroll({
      enabled: true,
      ...(usingHistory
        ? {}
        : {
            salaryMode,
            salaryRuleIds: selectedRuleIds,
            manualMonthlySalary: manualSalary,
          }),
      salaryInputMode,
      employmentStartISO,
      employmentStartSource: startSource,
      variableMonthlyPay: variablePay,
      transportAllowanceMode: transportMode,
      manualTransportAllowance: manualTransport,
      monthlyWithholding: withholding,
      vacationCarryoverDays: vacationCarryover,
      parametersOverrides,
      schedule,
    })
    if (!saved) {
      setError('save')
      hapticNotification('error')
      return 3
    }
    // The agenda toggles are the user's consent: keep the calendar in sync as
    // soon as the profile is saved, including removing disabled future rules.
    syncPayrollSchedule()
    clearDraft()
    hapticNotification('success')
    navigation.goBack()
  }

  const warning = (message: string) => (
    <Text {...typography.bodySm} color={colors.error}>
      {message}
    </Text>
  )
  return (
    <SheetStepper
      fitToContent
      title={profile ? 'Editar prestaciones' : 'Configurar prestaciones'}
      onClose={() => navigation.goBack()}
      saveLabel={firstRun ? 'Calcular' : 'Guardar cambios'}
      recovery={recovery}
      validate={validate}
      onSave={save}
      subview={
        calendarOpen
          ? {
              title: 'Fecha de ingreso',
              onBack: () => setCalendarOpen(false),
              content: (
                <MovementCalendar
                  value={employmentStartISO}
                  today={todayISO}
                  showQuickDays={false}
                  onMonthChange={() => {}}
                  onSelect={(value) => {
                    setEmploymentStartISO(value)
                    setStartSource('manual')
                    setCalendarOpen(false)
                    if (error === 'date') setError(undefined)
                  }}
                />
              ),
            }
          : undefined
      }
      pages={[
        {
          title: 'Origen de tu salario',
          content: (
            <>
              <View layout={{ gap: spacing.md }}>
                {usingHistory && resolution ? (
                  <View layout={{ gap: spacing.sm }}>
                    <View layout={{ gap: spacing.xxs }}>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.labelSm.fontSize}
                        lineHeight={typography.labelSm.lineHeight}
                        fontWeight={typography.labelSm.fontWeight}
                      >
                        {resolution.inputMode === 'gross'
                          ? 'Salario mensual bruto'
                          : 'Salario mensual neto'}
                      </Text>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleLg.fontSize}
                        lineHeight={typography.titleLg.lineHeight}
                        fontWeight={typography.titleLg.fontWeight}
                      >
                        {formatCOP(resolution.inputAmount)}
                      </Text>
                    </View>
                    {currentChange ? (
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {`desde ${formatSpanishDate(currentChange.effectiveFromISO, 'medium')}`}
                      </Text>
                    ) : null}
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.bodySm.fontWeight}
                    >
                      {`${historyEntries.length} ${historyEntries.length === 1 ? 'salario registrado' : 'salarios registrados'}`}
                    </Text>
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.bodySm.fontSize}
                      lineHeight={typography.bodySm.lineHeight}
                      fontWeight={typography.labelSm.fontWeight}
                    >
                      Los montos del historial están en{' '}
                      {resolution.inputMode === 'gross' ? 'bruto' : 'neto'}; para cambiar el modo,
                      elimina primero el historial.
                    </Text>
                    <Button
                      title="Ver historial"
                      variant="secondary"
                      size="sm"
                      layout={{ alignSelf: 'flex-start' }}
                      onPress={() => navigation.navigate('HistorialSalarialSheet')}
                    />
                    {resolution.detectedMonthly > 0 &&
                    resolution.detectedMonthly !== resolution.inputAmount ? (
                      <View layout={{ gap: spacing.sm }}>
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.bodySm.fontSize}
                          lineHeight={typography.bodySm.lineHeight}
                          fontWeight={typography.bodySm.fontWeight}
                        >
                          {`En Movimientos figuran ${formatCOP(resolution.detectedMonthly)} al mes. Si ese es tu salario actual, actualiza el historial.`}
                        </Text>
                        <Button
                          title={`Registrar ${formatCOP(resolution.detectedMonthly)} desde hoy`}
                          variant="subtle"
                          size="sm"
                          layout={{ alignSelf: 'flex-start' }}
                          onPress={() =>
                            navigation.navigate('HistorialSalarialSheet', {
                              prefillAmount: resolution.detectedMonthly,
                              prefillFromISO: todayISO,
                            })
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <>
                    <View layout={{ gap: spacing.xs }}>
                      <Text
                        color={colors.onSurface}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                      >
                        Tu salario
                      </Text>
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        Elige tus ingresos o escribe tu salario mensual.
                      </Text>
                    </View>
                    {view.detectedSources.length > 0 ? (
                      <View layout={{ gap: spacing.sm }}>
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.labelMd.fontSize}
                          lineHeight={typography.labelMd.lineHeight}
                          fontWeight={typography.labelMd.fontWeight}
                        >
                          Ingresos detectados
                        </Text>
                        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                          {view.detectedSources.map((source) => {
                            const selected =
                              salaryMode === 'detected' && selectedRuleIds.includes(source.ruleId)
                            return (
                              <Button
                                key={source.ruleId}
                                title={`${source.title} · ${formatCOP(source.amount)}${source.frequency === 'monthly' ? '' : '/pago'}`}
                                size="sm"
                                variant={selected ? 'tonal' : 'subtle'}
                                accessibilityLabel={`${source.title}, ${formatCOP(source.amount)} ${source.frequency === 'monthly' ? 'al mes' : 'por pago'}${selected ? ', seleccionado' : ''}`}
                                onPress={() => toggleSource(source.ruleId)}
                              />
                            )
                          })}
                        </View>
                        {salaryMode === 'detected' && selectedSources.length > 0 ? (
                          <View layout={{ gap: spacing.xxs }}>
                            <Text
                              color={colors.onSurfaceVariant}
                              fontSize={typography.labelMd.fontSize}
                              lineHeight={typography.labelMd.lineHeight}
                              fontWeight={typography.labelMd.fontWeight}
                            >
                              Así calculamos el salario mensual
                            </Text>
                            {selectedSources.map((source) => (
                              <Text
                                key={source.ruleId}
                                color={colors.onSurface}
                                fontSize={typography.bodySm.fontSize}
                                lineHeight={typography.bodySm.lineHeight}
                                fontWeight={typography.bodySm.fontWeight}
                              >
                                {describeSalarySource(
                                  source,
                                  state.rules.find((rule) => rule.id === source.ruleId),
                                )}
                              </Text>
                            ))}
                            {selectedSources.some(
                              (source) => source.frequency === 'semimonthly',
                            ) ? (
                              <Text
                                color={colors.onSurfaceVariant}
                                fontSize={typography.labelSm.fontSize}
                                lineHeight={typography.labelSm.lineHeight}
                                fontWeight={typography.labelSm.fontWeight}
                              >
                                Para calcular el salario mensual, multiplicamos cada quincena por
                                dos.
                              </Text>
                            ) : null}
                            {selectedSources.length > 1 ? (
                              <Text
                                color={colors.onSurfaceVariant}
                                fontSize={typography.labelSm.fontSize}
                                lineHeight={typography.labelSm.lineHeight}
                                fontWeight={typography.labelSm.fontWeight}
                              >
                                {'Estás sumando ' +
                                  selectedSources.length +
                                  ' ingresos. Revisa que no sea el mismo salario dos veces.'}
                              </Text>
                            ) : null}
                          </View>
                        ) : null}
                        {salaryMode === 'detected' && selectedSources.length === 1 ? (
                          <Button
                            title="Revisar ingreso"
                            variant="subtle"
                            size="sm"
                            layout={{ alignSelf: 'flex-start' }}
                            onPress={() => {
                              const source = selectedSources[0]
                              if (source !== undefined) {
                                navigation.navigate('MovimientoFormSheet', {
                                  ruleId: source.ruleId,
                                })
                              }
                            }}
                          />
                        ) : null}
                      </View>
                    ) : null}
                    <Button
                      title="Escribir salario manual"
                      variant={salaryMode === 'manual' ? 'tonal' : 'subtle'}
                      size="sm"
                      layout={{ alignSelf: 'flex-start' }}
                      onPress={() => {
                        setSalaryMode('manual')
                        setError(undefined)
                      }}
                    />
                    {profile ? (
                      <Button
                        title="Registrar salarios anteriores"
                        variant="subtle"
                        size="sm"
                        layout={{ alignSelf: 'flex-start' }}
                        onPress={() => navigation.navigate('HistorialSalarialSheet')}
                      />
                    ) : null}
                  </>
                )}
                {error === 'source'
                  ? warning(
                      usingHistory
                        ? 'Revisa el salario vigente en tu historial.'
                        : 'Selecciona un ingreso o elige escribir el salario manualmente.',
                    )
                  : null}
              </View>
            </>
          ),
        },
        {
          title: 'Salario mensual',
          content: (
            <View layout={{ gap: spacing.md }}>
              {!usingHistory && salaryMode === 'manual' ? (
                <MoneyInput
                  ref={salaryRef}
                  label="Salario mensual manual *"
                  value={manualSalary}
                  onChangeValue={(value) => {
                    setManualSalary(value)
                    setError(undefined)
                  }}
                  error={error === 'salary' ? 'Ingresa un salario mayor a $0.' : undefined}
                />
              ) : (
                <View layout={{ alignItems: 'center', gap: spacing.xs }}>
                  <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                    {usingHistory ? 'Salario vigente' : 'Salario mensual detectado'}
                  </Text>
                  <Text
                    {...typography.displayLg}
                    textAlign="center"
                    font={fonts.tabularBold}
                    color={colors.primary}
                  >
                    {formatCOP(effectiveInputAmount)}
                  </Text>
                  {usingHistory ? (
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      El historial determina el monto y el modo de cálculo.
                    </Text>
                  ) : null}
                </View>
              )}
              {!usingHistory ? (
                <View layout={{ gap: spacing.sm }}>
                  <Text {...typography.headlineMd} color={colors.onSurface}>
                    ¿Qué valor recibes?
                  </Text>
                  <SegmentedControl<SalaryInputMode>
                    variant="tonal"
                    options={[
                      { value: 'gross', label: 'Bruto' },
                      { value: 'net', label: 'Neto' },
                    ]}
                    value={salaryInputMode}
                    onChange={setSalaryInputMode}
                    fullWidth
                  />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    Bruto es antes de descuentos. Neto es lo que recibes.
                  </Text>
                </View>
              ) : null}
              {salaryInputMode === 'net' ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {`Bruto estimado: ${formatCOP(estimatedGross)}. Es una aproximación con salud, pensión y FSP.`}
                </Text>
              ) : null}
              {!usingHistory && salaryMode === 'detected'
                ? selectedSources.map((source) => (
                    <View key={source.ruleId} layout={{ gap: spacing.md }}>
                      <View
                        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                      >
                        <Icon
                          name="calendar"
                          layout={{ width: 18, height: 18 }}
                          style={{ tintColor: colors.onSurfaceVariant }}
                        />
                        <Text
                          {...typography.bodyMd}
                          color={colors.onSurfaceVariant}
                          layout={{ flex: 1 }}
                        >
                          Frecuencia
                        </Text>
                        <Text {...typography.titleMd} color={colors.onSurface}>
                          {frequencyLabel(source.frequency)}
                        </Text>
                      </View>
                      {(source.frequency === 'semimonthly'
                        ? ['Primer pago', 'Segundo pago']
                        : [source.title]
                      ).map((label) => (
                        <View
                          key={label}
                          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                        >
                          <Icon
                            name="briefcase"
                            layout={{ width: 18, height: 18 }}
                            style={{ tintColor: colors.onSurfaceVariant }}
                          />
                          <Text
                            {...typography.bodyMd}
                            color={colors.onSurfaceVariant}
                            layout={{ flex: 1 }}
                          >
                            {label}
                          </Text>
                          <Text
                            {...typography.titleMd}
                            font={fonts.tabularBold}
                            color={colors.onSurface}
                          >
                            {formatCOP(source.amount)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ))
                : null}
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Text {...typography.titleMd} color={colors.onSurface} layout={{ flex: 1 }}>
                  Base de prestaciones
                </Text>
                <Text {...typography.headlineMd} font={fonts.tabularBold} color={colors.primary}>
                  {formatCOP(basePreview)}
                </Text>
              </View>
              <Text
                {...typography.bodySm}
                color={colors.onSurfaceVariant}
              >{`Auxilio ${formatCOP(transportPreview)}`}</Text>
              {!usingHistory && salaryMode === 'detected' ? (
                <Button
                  title="Editar salario"
                  variant="tonal"
                  fullWidth
                  leftIcon={
                    <Icon
                      name="edit"
                      layout={{ width: 20, height: 20 }}
                      style={{ tintColor: colors.primary }}
                    />
                  }
                  onPress={() => {
                    setManualSalary(effectiveInputAmount)
                    setSalaryMode('manual')
                    setError(undefined)
                  }}
                />
              ) : null}
            </View>
          ),
        },
        {
          title: 'Fechas y auxilio',
          content: (
            <View layout={{ gap: spacing.md }}>
              <MovementDateField
                label="Fecha de ingreso"
                error={error === 'date' ? 'Elige una fecha de ingreso hasta hoy.' : undefined}
                value={employmentStartISO}
                actions={[]}
                open={false}
                onToggle={() => {}}
                onCalendar={() => setCalendarOpen(true)}
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {startSource === 'salary' && detectedStart
                  ? `Usamos la fecha de inicio de tu salario.`
                  : 'Calculamos tus prestaciones desde esta fecha.'}
              </Text>
              {detectedStart && employmentStartISO !== detectedStart ? (
                <Button
                  title={`Usar ${formatSpanishDate(detectedStart, 'short')}`}
                  variant="subtle"
                  size="sm"
                  layout={{ alignSelf: 'flex-start' }}
                  onPress={() => {
                    setEmploymentStartISO(detectedStart)
                    if (error === 'date') setError(undefined)
                    setStartSource('salary')
                  }}
                />
              ) : null}

              <View layout={{ gap: spacing.sm }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  Auxilio de transporte
                </Text>
                <SegmentedControl<TransportMode>
                  variant="tonal"
                  options={[
                    { value: 'auto', label: 'Automático' },
                    { value: 'manual', label: 'Manual' },
                    { value: 'none', label: 'No aplica' },
                  ]}
                  value={transportMode}
                  onChange={(mode) => {
                    setTransportMode(mode)
                    if (error === 'transport') setError(undefined)
                  }}
                  fullWidth
                />
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {transportMode === 'auto'
                    ? `Aplica si tu salario no supera 2 SMMLV (${formatCOP(yearParameters.smmlv * 2)}).`
                    : transportMode === 'none'
                      ? 'No se suma auxilio a la base.'
                      : 'Escribe el valor mensual que recibes por transporte.'}
                </Text>
                {transportMode === 'manual' ? (
                  <MoneyInput
                    label="Auxilio mensual"
                    value={manualTransport}
                    ref={transportRef}
                    error={
                      error === 'transport'
                        ? 'Ingresa el auxilio o selecciona No aplica.'
                        : undefined
                    }
                    onChangeValue={(value) => {
                      setManualTransport(value)
                      if (error === 'transport') setError(undefined)
                    }}
                  />
                ) : null}
              </View>
            </View>
          ),
        },
        {
          title: 'Agenda y más opciones',
          content: (
            <>
              <View layout={{ gap: spacing.md }}>
                <View layout={{ gap: spacing.xs }}>
                  <Text
                    color={colors.onSurface}
                    fontSize={typography.titleMd.fontSize}
                    lineHeight={typography.titleMd.lineHeight}
                    fontWeight={typography.titleMd.fontWeight}
                  >
                    Agenda
                  </Text>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    fontWeight={typography.bodySm.fontWeight}
                  >
                    La prima y los intereses son ingresos. Las cesantías van al fondo.
                  </Text>
                </View>
                <ToggleSwitch
                  label="Agendar prima"
                  value={schedule.prima}
                  onValueChange={(value) =>
                    setSchedule((current) => ({ ...current, prima: value }))
                  }
                />
                <ToggleSwitch
                  label="Agendar intereses"
                  value={schedule.intereses}
                  onValueChange={(value) =>
                    setSchedule((current) => ({ ...current, intereses: value }))
                  }
                />

                <SelectField
                  label="Bolsillo destino"
                  options={pocketOptions}
                  value={schedule.pocketId}
                  onChange={(value) => setSchedule((current) => ({ ...current, pocketId: value }))}
                  hint="Aquí recibirás la prima y los intereses."
                />
              </View>
              <AdvancedOptions
                title="Más opciones"
                summary="Variables, retención, vacaciones y valores legales"
              >
                <MoneyInput
                  label="Pago variable promedio"
                  value={variablePay}
                  onChangeValue={setVariablePay}
                  hint="Comisiones, horas extra o bonos habituales que entran en la base."
                />
                <MoneyInput
                  label="Retención mensual (opcional)"
                  value={withholding}
                  onChangeValue={setWithholding}
                  hint="La usamos para calcular cuánto recibes."
                />
                <TextField
                  label="Vacaciones de años anteriores (días hábiles)"
                  value={vacationCarryover === 0 ? '' : asNumber(vacationCarryover)}
                  keyboardType="numeric"
                  onBeforeTextChange={(edit) => edit.proposedText.replace(/[^\d]/g, '').slice(0, 3)}
                  onChangeText={(value) =>
                    setVacationCarryover(Math.max(0, Number.parseInt(value, 10) || 0))
                  }
                  placeholder="0"
                />

                <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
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
                    >
                      {`Valores legales ${year}`}
                    </Text>
                    <Button
                      title="Restaurar"
                      variant="subtle"
                      size="sm"
                      onPress={resetParameters}
                    />
                  </View>
                  <MoneyInput
                    label="Salario mínimo (SMMLV)"
                    value={yearParameters.smmlv}
                    onChangeValue={(value) => updateParameter('smmlv', value)}
                  />
                  <MoneyInput
                    label="Auxilio de transporte"
                    value={yearParameters.transportAllowance}
                    onChangeValue={(value) => updateParameter('transportAllowance', value)}
                  />
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    {PAYROLL_PARAMETERS[Number(year)]
                      ? 'Valores de referencia editables. Confírmalos con el decreto vigente.'
                      : `No tenemos valores oficiales para ${year}; usamos los de ${yearParameters.year}.`}
                  </Text>
                </Card>
              </AdvancedOptions>
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <Icon
                  name="alert"
                  resizeMode="contain"
                  layout={{ width: 14, height: 14 }}
                  style={{ tintColor: colors.onSurfaceVariant }}
                />
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                  layout={{ flex: 1 }}
                >
                  Son estimaciones. Compáralas con tu nómina.
                </Text>
              </View>
              {error === 'save'
                ? warning(
                    'No se pudieron guardar las prestaciones. Revisa los valores e inténtalo de nuevo.',
                  )
                : null}
              {profile ? (
                <DangerAction
                  title="Eliminar prestaciones"
                  onConfirm={() => {
                    clearPayroll()
                    clearDraft()
                    navigation.goBack()
                  }}
                />
              ) : null}
            </>
          ),
        },
      ]}
    />
  )
}
