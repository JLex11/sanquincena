import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon } from '../../assets/icons'
import { Badge, Button, Card, EmptyStateCard, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { PayrollPayout } from '../../domain/payroll/types'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'

function statusLabel(
  payout: PayrollPayout,
  status: ReturnType<typeof usePayrollView>['statuses'][number] | undefined,
): string {
  if (payout.concept === 'cesantias') {
    return status?.paid ? 'Consignada' : 'Pendiente de consignar'
  }
  if (status?.paid) return 'Recibido'
  if (status?.receivedAmount !== undefined && status.receivedAmount > 0 && !status.paid) {
    return 'Recibido parcial'
  }
  if (status?.missingRule || status?.dismissed) return 'Falta agendar'
  if (status?.scheduled) return 'Agendado'
  return 'Sin agendar'
}

function statusTone(
  payout: PayrollPayout,
  status: ReturnType<typeof usePayrollView>['statuses'][number] | undefined,
): 'neutral' | 'primary' | 'warning' | 'error' {
  if (payout.concept === 'cesantias') return status?.paid ? 'primary' : 'neutral'
  if (status?.paid) return 'primary'
  if (status?.receivedAmount !== undefined && status.receivedAmount > 0 && !status.paid) {
    return 'warning'
  }
  if (status?.missingRule || status?.dismissed) return 'warning'
  if (status?.scheduled) return 'primary'
  return 'neutral'
}

function ConceptRow({
  payout,
  amount,
  displayDateISO,
  manualOverride,
  statusText,
  tone,
  onOpen,
}: {
  payout: PayrollPayout
  amount: number
  displayDateISO: string
  manualOverride: boolean
  statusText: string
  tone: 'neutral' | 'primary' | 'warning' | 'error'
  onOpen: () => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.md,
      }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {payout.periodLabel}
        </Text>
        <View
          layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}
        >
          <Badge label={statusText} tone={tone} size="sm" />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            {payout.affectsCash
              ? `Pago: ${formatSpanishDate(displayDateISO, 'medium')}`
              : `Consignación: ${formatSpanishDate(displayDateISO, 'medium')}`}
          </Text>
        </View>
      </View>
      <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(amount)}
        </Text>
        {manualOverride ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
          >
            Monto editado
          </Text>
        ) : null}
        <Button title="Ver" variant="subtle" size="sm" onPress={onOpen} />
      </View>
    </View>
  )
}

function OtherCalculationRow({
  title,
  detail,
  onPress,
}: {
  title: string
  detail: string
  onPress: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.md,
      }}
    >
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={2}
        >
          {detail}
        </Text>
      </View>
      <Button title="Abrir" variant="subtle" size="sm" onPress={onPress} />
    </View>
  )
}

function Divider() {
  const { colors, spacing } = useTheme()
  return (
    <View
      layout={{ height: 1, marginHorizontal: spacing.lg }}
      style={{ background: colors.outlineVariant }}
    />
  )
}

export function PrestacionesScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const { colors, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const { patchPayrollSchedule, syncPayrollSchedule } = useFinancialActions()
  const [message, setMessage] = useState<string | undefined>()

  if (!view.isConfigured || !view.calculation) {
    return (
      <View
        layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: spacing.pageMargin }}
        style={{ background: colors.background }}
      >
        <EmptyStateCard
          title={view.hasDetectedSalary ? 'Calcula tus prestaciones' : 'Aún no hay salario'}
          description={
            view.hasDetectedSalary
              ? `Detectamos un salario de ${formatCOP(view.detectedMonthly)}/mes. Configura una vez y verás prima, cesantías, intereses y vacaciones.`
              : 'Registra tu salario en Movimientos o escríbelo para estimar tus prestaciones sociales.'
          }
          icon={
            <Icon
              name="wallet"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
          }
          primaryAction={{
            label: 'Configurar prestaciones',
            onPress: () => navigation.navigate('PrestacionesConfigSheet', { firstRun: true }),
          }}
        />
      </View>
    )
  }

  const profile = view.profile!
  const calculation = view.calculation
  const historyEntries = view.resolution?.historyEntries ?? []
  const currentChange = view.resolution?.currentChange
  const lastHistoryChange = historyEntries[historyEntries.length - 1]
  const historySubtitle =
    historyEntries.length === 0 || !lastHistoryChange
      ? 'Sin registrar'
      : `${historyEntries.length} ${historyEntries.length === 1 ? 'salario' : 'salarios'} · último desde ${formatSpanishDate(lastHistoryChange.effectiveFromISO, 'short')}`
  const schedule = profile.schedule
  const currentPayments = [
    calculation.current.primaJunio,
    calculation.current.primaDiciembre,
    calculation.current.cesantias,
    calculation.current.intereses,
  ].filter((payout) => payout.amount > 0)
  const statusFor = (payout: PayrollPayout) =>
    view.statuses.find((status) => status.payout.periodKey === payout.periodKey)
  const isPartial = (status: (typeof view.statuses)[number]) =>
    status.receivedAmount > 0 && !status.paid
  const nextDateFor = (status: (typeof view.statuses)[number]) =>
    status.missingDateISO ?? status.scheduled?.dateISO ?? status.payout.payDateISO
  const next = view.statuses
    .filter(
      (status) =>
        status.payout.affectsCash &&
        !status.paid &&
        (isPartial(status) || nextDateFor(status) >= calculation.asOfISO),
    )
    .sort((a, b) => nextDateFor(a).localeCompare(nextDateFor(b)))[0]

  const sync = () => {
    const result = syncPayrollSchedule()
    const total = result.created + result.updated + result.removed
    setMessage(
      total === 0
        ? 'Tu agenda ya está al día.'
        : `${result.created} pagos creados, ${result.updated} actualizados y ${result.removed} retirados.`,
    )
  }

  const updateSchedule = (patch: Partial<typeof schedule>) => {
    patchPayrollSchedule(patch)
    const result = syncPayrollSchedule()
    setMessage(
      result.created + result.updated + result.removed === 0
        ? 'Agenda actualizada.'
        : `${result.created} pagos creados y ${result.updated} actualizados.`,
    )
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
      >
        <ScrollViewContent
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.lg,
            paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.xl,
            gap: spacing.lg,
          }}
        >
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: spacing.md,
              }}
            >
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.headlineMd.fontSize}
                  lineHeight={typography.headlineMd.lineHeight}
                  fontWeight={typography.headlineMd.fontWeight}
                  numberOfLines={1}
                >
                  {`Prestaciones ${calculation.currentYear}`}
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                  numberOfLines={2}
                >
                  {`Salario bruto ${formatCOP(calculation.base.monthlySalary)} · Auxilio ${formatCOP(calculation.base.transportAllowance)}${currentChange ? ` · desde ${formatSpanishDate(currentChange.effectiveFromISO, 'short')}` : ''}`}
                </Text>
              </View>
              <Button
                title="Editar"
                variant="secondary"
                size="sm"
                onPress={() => navigation.navigate('PrestacionesConfigSheet', { firstRun: false })}
              />
            </View>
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
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                >
                  {formatCOP(calculation.base.prestacionesBase)}
                </Text>
              </View>
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Vacaciones
                </Text>
                <Text
                  color={colors.primary}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                >
                  {`${calculation.vacations.balanceDays.toFixed(1)} días`}
                </Text>
              </View>
            </View>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <OtherCalculationRow
              title="Historial de salario"
              detail={historySubtitle}
              onPress={() => navigation.navigate('HistorialSalarialSheet')}
            />
          </Card>

          {next ? (
            <Card variant="container" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: spacing.sm,
                }}
              >
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  Próximo pago
                </Text>
                <Badge
                  label={
                    isPartial(next)
                      ? 'Recibido parcial'
                      : next.scheduled
                        ? 'Agendado'
                        : next.missingRule || next.dismissed
                          ? 'Falta agendar'
                          : 'Sin agendar'
                  }
                  tone={
                    isPartial(next)
                      ? 'warning'
                      : next.scheduled
                        ? 'primary'
                        : next.missingRule || next.dismissed
                          ? 'warning'
                          : 'neutral'
                  }
                  size="sm"
                />
              </View>
              <Text
                color={colors.onSurface}
                fontSize={typography.headlineMd.fontSize}
                lineHeight={typography.headlineMd.lineHeight}
                fontWeight={typography.headlineMd.fontWeight}
              >
                {next.payout.periodLabel}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {`${formatCOP(isPartial(next) ? next.missingAmount : next.scheduled?.manualOverride ? next.scheduled.amount : next.payout.amount)} · ${formatSpanishDate(nextDateFor(next), 'medium')}`}
              </Text>
            </Card>
          ) : null}

          {view.warnings
            .filter(
              (warning) =>
                warning.code === 'fallback_parameters' ||
                warning.code === 'salary_below_minimum' ||
                warning.code === 'no_salary_source',
            )
            .map((warning) => (
              <Card key={warning.code} variant="warning" padding={spacing.md}>
                <Text
                  color={colors.onWarningContainer}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                  fontWeight={typography.bodySm.fontWeight}
                >
                  {warning.message}
                </Text>
              </Card>
            ))}
          {view.warnings.some((warning) => warning.code === 'net_estimated') ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              El salario bruto es una estimación a partir del valor neto que recibes.
            </Text>
          ) : null}

          <View layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
            >
              Este año
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              Montos estimados si trabajas el periodo completo.
            </Text>
          </View>

          <Card variant="surface" padding={0}>
            {currentPayments.map((payout, index) => {
              const status = statusFor(payout)
              const displayAmount =
                status?.manualOverride && status.scheduled ? status.scheduled.amount : payout.amount
              return (
                <View key={payout.periodKey}>
                  <View layout={{ paddingHorizontal: spacing.lg }}>
                    <ConceptRow
                      payout={payout}
                      amount={displayAmount}
                      displayDateISO={status?.scheduled?.dateISO ?? payout.payDateISO}
                      manualOverride={status?.manualOverride === true}
                      statusText={statusLabel(payout, status)}
                      tone={statusTone(payout, status)}
                      onOpen={() =>
                        navigation.navigate('PrestacionDetalleSheet', {
                          periodKey: payout.periodKey,
                        })
                      }
                    />
                  </View>
                  {index < currentPayments.length - 1 ? <Divider /> : null}
                </View>
              )
            })}
            {currentPayments.length === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                layout={{ padding: spacing.lg }}
              >
                Aún no hay periodos causados con este salario y esta fecha de ingreso.
              </Text>
            ) : null}
          </Card>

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
                La prima y los intereses se agendan como ingresos. Las cesantías no tocan tu
                liquidez: solo te avisamos cuando corresponde consignarlas.
              </Text>
            </View>
            <ToggleSwitch
              label="Agendar prima"
              value={schedule.prima}
              onValueChange={(value) => updateSchedule({ prima: value })}
            />
            <ToggleSwitch
              label="Agendar intereses"
              value={schedule.intereses}
              onValueChange={(value) => updateSchedule({ intereses: value })}
            />

            <Button title="Actualizar agenda" variant="secondary" fullWidth onPress={sync} />
            {message ? (
              <Text
                color={colors.primary}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {message}
              </Text>
            ) : null}
          </Card>

          <View layout={{ gap: spacing.xs }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
            >
              Otros cálculos
            </Text>
          </View>

          <Card variant="surface" padding={0}>
            <View layout={{ paddingHorizontal: spacing.lg }}>
              <OtherCalculationRow
                title="Salario neto"
                detail={`Bruto, salud, pensión, FSP y lo que te queda: ${formatCOP(calculation.netSalary.net)}`}
                onPress={() => navigation.navigate('SalarioNetoSheet')}
              />
            </View>
            <Divider />
            <View layout={{ paddingHorizontal: spacing.lg }}>
              <OtherCalculationRow
                title="Horas extra y recargos"
                detail="Calcula recargos nocturnos, extras y dominicales con tu salario."
                onPress={() => navigation.navigate('HorasExtraSheet')}
              />
            </View>
            <Divider />
            <View layout={{ paddingHorizontal: spacing.lg }}>
              <OtherCalculationRow
                title="Vacaciones"
                detail={`${calculation.vacations.balanceDays.toFixed(1)} días hábiles · ${formatCOP(calculation.vacations.amount)}`}
                onPress={() => navigation.navigate('VacacionesSheet')}
              />
            </View>
            <Divider />
            <View layout={{ paddingHorizontal: spacing.lg }}>
              <OtherCalculationRow
                title="Liquidación final"
                detail="Estimación si terminas el contrato: prima, cesantías, intereses y vacaciones."
                onPress={() => navigation.navigate('LiquidacionSheet')}
              />
            </View>
          </Card>

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
          >
            Cálculo orientativo basado en el Código Sustantivo del Trabajo. Revisa siempre tu nómina
            y los decretos del año.
          </Text>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
