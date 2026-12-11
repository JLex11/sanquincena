import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  AdvancedOptions,
  Button,
  Card,
  SegmentedControl,
  SelectField,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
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
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'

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
  const { colors, spacing, typography } = useTheme()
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
  const [error, setError] = useState<string | undefined>()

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
      current.includes(ruleId) ? current.filter((item) => item !== ruleId) : [...current, ruleId],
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

  const save = () => {
    if (effectiveInputAmount <= 0) {
      setError('Ingresa un salario mayor a $0 para calcular las prestaciones.')
      return
    }
    if (employmentStartISO > todayISO) {
      setError('La fecha de ingreso no puede ser futura.')
      return
    }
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
      setError('No se pudo guardar la configuración. Revisa los valores e inténtalo de nuevo.')
      return
    }
    // The agenda toggles are the user's consent: keep the calendar in sync as
    // soon as the profile is saved, including removing disabled future rules.
    syncPayrollSchedule()
    navigation.goBack()
  }

  const footer = calendarOpen ? (
    <Button
      title="Volver al formulario"
      variant="secondary"
      fullWidth
      onPress={() => setCalendarOpen(false)}
    />
  ) : (
    <View layout={{ gap: spacing.sm }}>
      <Button
        title={firstRun ? 'Calcular prestaciones' : 'Guardar cambios'}
        fullWidth
        onPress={save}
      />
      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
        <Button
          title="Cancelar"
          variant="secondary"
          layout={{ flex: 1 }}
          onPress={() => navigation.goBack()}
        />
        {profile ? (
          <Button
            title="Eliminar"
            variant="destructiveGhost"
            layout={{ flex: 1 }}
            onPress={() => {
              clearPayroll()
              navigation.goBack()
            }}
          />
        ) : null}
      </View>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
      >
        Cálculo orientativo. Tu empleador o fondo pueden aplicar ajustes propios.
      </Text>
    </View>
  )

  return (
    <SheetFormLayout
      title={profile ? 'Editar prestaciones' : 'Tus prestaciones'}
      subtitle={`Salario y fechas para estimar ${year}`}
      onClose={() => navigation.goBack()}
      footer={footer}
    >
      {calendarOpen ? (
        <MovementCalendar
          value={employmentStartISO}
          today={todayISO}
          showQuickDays={false}
          onMonthChange={() => {}}
          onSelect={(value) => {
            setEmploymentStartISO(value)
            setStartSource('manual')
            setCalendarOpen(false)
            setError(undefined)
          }}
        />
      ) : (
        <>
          {error ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {error}
            </Text>
          ) : null}

          <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
                Usa las reglas que ya tienes en Movimientos o escribe el valor mensual.
              </Text>
            </View>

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
                      {`Tu regla de Movimientos suma ${formatCOP(resolution.detectedMonthly)}/mes (en ${resolution.inputMode === 'gross' ? 'bruto' : 'neto'}, como está configurado) y tu historial vigente es ${formatCOP(resolution.inputAmount)}. Si corresponde a tu salario actual, regístralo desde hoy en el historial.`}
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
                        {selectedSources.some((source) => source.frequency === 'semimonthly') ? (
                          <Text
                            color={colors.onSurfaceVariant}
                            fontSize={typography.labelSm.fontSize}
                            lineHeight={typography.labelSm.lineHeight}
                            fontWeight={typography.labelSm.fontWeight}
                          >
                            Cada pago quincenal cuenta como una mitad del mes. Si te pagan una vez
                            al mes, corrige la regla.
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
                        title="Revisar regla de salario"
                        variant="subtle"
                        size="sm"
                        layout={{ alignSelf: 'flex-start' }}
                        onPress={() => {
                          const source = selectedSources[0]
                          if (source !== undefined) {
                            navigation.navigate('MovimientoFormSheet', { ruleId: source.ruleId })
                          }
                        }}
                      />
                    ) : null}
                    <Button
                      title="Escribir salario manual"
                      variant="subtle"
                      size="sm"
                      layout={{ alignSelf: 'flex-start' }}
                      onPress={() => setSalaryMode('manual')}
                    />
                  </View>
                ) : null}

                <MoneyInput
                  label={
                    salaryMode === 'detected' ? 'Salario mensual detectado' : 'Salario mensual'
                  }
                  value={inputAmount}
                  onChangeValue={(value) => {
                    setSalaryMode('manual')
                    setManualSalary(value)
                    setError(undefined)
                  }}
                  hint={
                    salaryMode === 'detected'
                      ? `Suma de las reglas seleccionadas. Si lo editas, pasa a modo manual.`
                      : 'Puedes escribir el bruto o el neto; elige abajo.'
                  }
                />

                <View layout={{ gap: spacing.sm }}>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelMd.fontSize}
                    lineHeight={typography.labelMd.lineHeight}
                    fontWeight={typography.labelMd.fontWeight}
                  >
                    ¿El valor es bruto o neto?
                  </Text>
                  <SegmentedControl<SalaryInputMode>
                    options={[
                      { value: 'gross', label: 'Bruto' },
                      { value: 'net', label: 'Neto (lo que recibes)' },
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
                    Elige Bruto si la regla de Movimientos guarda tu salario bruto; Neto si guarda
                    lo que te llega.
                  </Text>
                </View>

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

                {profile ? (
                  <Button
                    title="Registrar mi histórico de salario"
                    variant="subtle"
                    size="sm"
                    layout={{ alignSelf: 'flex-start' }}
                    onPress={() => navigation.navigate('HistorialSalarialSheet')}
                  />
                ) : null}
              </>
            )}

            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />

            <View layout={{ flexDirection: 'row', gap: spacing.md }}>
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Base de prestaciones
                </Text>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  {formatCOP(basePreview)}
                </Text>
              </View>
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Auxilio
                </Text>
                <Text
                  color={transportPreview > 0 ? colors.primary : colors.onSurfaceVariant}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  {formatCOP(transportPreview)}
                </Text>
              </View>
            </View>
          </Card>

          <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Fechas y auxilio
            </Text>
            <MovementDateField
              label="Fecha de ingreso"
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
                ? `Tomada de tu regla de salario (${formatSpanishDate(detectedStart, 'medium')}).`
                : 'Se usa para prorratear el primer semestre y el año.'}
            </Text>
            {detectedStart && employmentStartISO !== detectedStart ? (
              <Button
                title={`Usar ${formatSpanishDate(detectedStart, 'short')}`}
                variant="subtle"
                size="sm"
                layout={{ alignSelf: 'flex-start' }}
                onPress={() => {
                  setEmploymentStartISO(detectedStart)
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
                options={[
                  { value: 'auto', label: 'Automático' },
                  { value: 'manual', label: 'Manual' },
                  { value: 'none', label: 'No aplica' },
                ]}
                value={transportMode}
                onChange={setTransportMode}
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
                  onChangeValue={setManualTransport}
                />
              ) : null}
            </View>
          </Card>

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
              hint="Si la conoces, se descuenta en el cálculo de salario neto. No la estimamos."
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
                <Button title="Restaurar" variant="subtle" size="sm" onPress={resetParameters} />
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

          <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
                La prima y los intereses se pueden agendar como ingresos. Las cesantías solo se
                muestran porque van al fondo.
              </Text>
            </View>
            <ToggleSwitch
              label="Agendar prima"
              value={schedule.prima}
              onValueChange={(value) => setSchedule((current) => ({ ...current, prima: value }))}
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
              hint="Ahí entrarán la prima y los intereses cuando los marques como recibidos."
            />
          </Card>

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
              Los cálculos son una estimación. Revisa siempre tu nómina y los decretos del año.
            </Text>
          </View>
        </>
      )}
    </SheetFormLayout>
  )
}
