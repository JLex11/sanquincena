import { useNavigation } from 'nitro-ui-navigation'
import {
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import {
  Button,
  Card,
  EmptyStateCard,
  FloatingBackButton,
  FloatingHeader,
  getFloatingHeaderContentOffset,
  InlineNotice,
  ProgressBar,
  ToggleSwitch,
  useScrollingHeader,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface, IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { PayrollPayout } from '../../domain/payroll/types'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { PayrollTimelineHero } from './PayrollTimelineHero'
import { payrollTimeline } from './payrollTimeline'

function AccrualRow({
  payout,
  detail,
  warning,
  onPress,
}: {
  payout: PayrollPayout
  detail: string
  warning: boolean
  onPress: () => void
}) {
  const { colors, spacing, fonts, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  const title = payout.periodLabel.replace(/ \d{4}$/, '')
  const accrued = formatCOP(payout.accruedToDate)
  const total = formatCOP(payout.amount)
  useAccessibility(
    viewRef,
    `${title}. Acumulado ${accrued} de ${total}. ${detail}. Ver detalle`,
    'button',
    true,
    false,
    onPress,
  )
  return (
    <View
      ref={viewRef}
      isUserInteractionEnabled
      gestureRecognizers={gestureRecognizers}
      layout={{ gap: spacing.xs, paddingVertical: spacing.sm }}
    >
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        <Text {...typography.titleMd} color={colors.onSurface} layout={{ flex: 1, minWidth: 120 }}>
          {title}
        </Text>
        <Text {...typography.titleMd} font={fonts.tabularBold} color={colors.onSurface}>
          {accrued}
        </Text>
        <Icon
          name="arrow"
          layout={{ width: 14, height: 14 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>
      <ProgressBar
        value={payout.accruedToDate / payout.amount}
        tone={warning ? 'warning' : 'primary'}
        animated={false}
      />
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        <Text
          {...typography.bodySm}
          layout={{ flex: 1, minWidth: 120 }}
          color={warning ? colors.onWarningContainer : colors.onSurfaceVariant}
        >
          {detail}
        </Text>
        <Text {...typography.bodySm} font={fonts.tabularRegular} color={colors.onSurfaceVariant}>
          {`de ${total}`}
        </Text>
      </View>
    </View>
  )
}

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

function PayrollRow({
  icon,
  title,
  detail,
  amount,
  warning,
  highlight,
  onPress,
}: {
  icon: IconName
  title: string
  detail?: string
  amount?: number
  warning?: boolean
  highlight?: boolean
  onPress?: () => void
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  const interactive = Boolean(onPress)
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: interactive,
    onPress: () => onPress?.(),
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    interactive
      ? [title, detail, amount !== undefined ? formatCOP(amount) : undefined]
          .filter(Boolean)
          .join('. ')
      : undefined,
    'button',
    interactive,
    false,
    () => onPress?.(),
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={interactive}
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 54,
        gap: spacing.sm,
        paddingVertical: spacing.sm,
      }}
    >
      <IconTile icon={icon} warning={warning} />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface}>
          {title}
        </Text>
        {detail ? (
          <Text
            {...typography.bodySm}
            color={warning ? colors.onWarningContainer : colors.onSurfaceVariant}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {amount !== undefined ? (
        <Text
          {...typography.titleMd}
          font={fonts.tabularBold}
          color={highlight ? colors.primary : colors.onSurface}
          layout={{ maxWidth: '45%' }}
        >
          {formatCOP(amount)}
        </Text>
      ) : null}
      {interactive ? (
        <Icon
          name="arrow"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      ) : null}
    </View>
  )
}

function Divider() {
  const { spacing, colors } = useTheme()
  return (
    <View
      layout={{ height: 1, marginVertical: spacing.sm }}
      style={{ background: colors.outlineVariant }}
    />
  )
}
export function PrestacionesScreen() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const { colors, spacing, typography, fonts } = useTheme()
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const topBar = (
    <FloatingHeader
      title="Prestaciones"
      scroll={header}
      blurSourceRef={contentRef}
      showSidebarButton={false}
      leftContent={<FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />}
    />
  )
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const split = layout.supportsTwoPanes
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const empty = !view.isConfigured || !view.calculation
  const gutter = Math.max(0, (layout.contentWidth - (empty ? 560 : split ? 1120 : 760)) / 2)
  const frame = { flex: 1 }
  const leftEdge = layout.adaptive ? insets.left + gutter : 0
  const rightEdge = layout.adaptive ? insets.right + gutter : 0
  const { patchPayrollSchedule, syncPayrollSchedule } = useFinancialActions()
  const [message, setMessage] = useState<{ scope: 'sync' | 'schedule'; text: string } | undefined>()
  const [selection, setSelection] = useState<{ year: number; day: number }>()

  if (!view.isConfigured || !view.calculation || !view.inputs) {
    return (
      <View layout={frame} style={{ background: colors.canvas }}>
        <View ref={contentRef} layout={{ flex: 1 }}>
          <ScrollView
            onScroll={header.onScroll}
            contentInsetAdjustmentBehavior="never"
            layout={{ flex: 1 }}
          >
            <ScrollViewContent
              layout={{
                paddingTop: top + spacing.xl,
                paddingLeft: spacing.pageMargin + leftEdge,
                paddingRight: spacing.pageMargin + rightEdge,
                paddingBottom: insets.bottom + spacing.xl,
              }}
            >
              <EmptyStateCard
                title={view.hasDetectedSalary ? 'Calcula tus prestaciones' : 'Aún no hay salario'}
                description={
                  view.hasDetectedSalary
                    ? `Detectamos un salario de ${formatCOP(view.detectedMonthly)}/mes. Configura una vez y verás prima, cesantías, intereses y vacaciones.`
                    : 'Registra tu salario en Plata → Ingresos y gastos o escríbelo aquí para estimar tus prestaciones sociales.'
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
            </ScrollViewContent>
          </ScrollView>
        </View>
        {topBar}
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
  const timeline = payrollTimeline(
    view.inputs,
    selection?.year === calculation.currentYear ? selection.day : undefined,
  )
  const currentPayments = timeline.payouts.filter((payout) => payout.amount > 0)
  const selectDay = (day: number) =>
    setSelection(day === timeline.today ? undefined : { year: calculation.currentYear, day })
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
    setMessage({
      scope: 'sync',
      text:
        total === 0
          ? 'Tu agenda ya está al día.'
          : `${result.created} pagos creados, ${result.updated} actualizados y ${result.removed} retirados.`,
    })
  }

  const updateSchedule = (patch: Partial<typeof schedule>) => {
    patchPayrollSchedule(patch)
    const result = syncPayrollSchedule()
    setMessage({
      scope: 'schedule',
      text:
        result.created + result.updated + result.removed === 0
          ? 'Agenda actualizada.'
          : `${result.created} pagos creados y ${result.updated} actualizados.`,
    })
  }

  const configuredTopBar = (
    <FloatingHeader
      title="Prestaciones"
      scroll={header}
      blurSourceRef={contentRef}
      showSidebarButton={false}
      leftContent={<FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />}
      actions={{
        menuAccessibilityLabel: 'Opciones de prestaciones',
        items: [
          {
            id: 'edit-salary',
            label: 'Editar salario',
            icon: 'edit',
            onPress: () => navigation.navigate('PrestacionesConfigSheet', { firstRun: false }),
          },
          {
            id: 'history',
            label: 'Historial de salario',
            icon: 'clock',
            onPress: () => navigation.navigate('HistorialSalarialSheet'),
          },
        ],
      }}
    />
  )

  return (
    <View layout={frame} style={{ background: colors.canvas }}>
      <View ref={contentRef} layout={{ flex: 1 }}>
        <ScrollView
          onScroll={header.onScroll}
          layout={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
        >
          <ScrollViewContent
            layout={{ paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.xl }}
          >
            <View
              style={{ background: colors.primaryContainer }}
              layout={{
                paddingTop: top,
                paddingLeft:
                  leftEdge +
                  (split
                    ? Math.max(spacing.pageMargin, (Math.min(layout.contentWidth, 1120) - 560) / 2)
                    : spacing.pageMargin),
                paddingRight:
                  rightEdge +
                  (split
                    ? Math.max(spacing.pageMargin, (Math.min(layout.contentWidth, 1120) - 560) / 2)
                    : spacing.pageMargin),
                paddingBottom: spacing.lg,
                gap: spacing.lg,
              }}
            >
              <PayrollTimelineHero timeline={timeline} onSelect={selectDay} />
            </View>
            <ConnectedSurface backdropColor={colors.primaryContainer}>
              <View
                layout={{
                  paddingLeft: leftEdge,
                  paddingRight: rightEdge,
                  gap: split ? spacing.xl : spacing.sm,
                  flexDirection: split ? 'row' : 'column',
                }}
              >
                <View layout={{ gap: spacing.sm, ...(split ? { flex: 1 } : {}) }}>
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text {...typography.headlineMd} color={colors.onSurface}>
                      Tus prestaciones
                    </Text>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Hoy"
                      disabled={timeline.today === timeline.day}
                      accessibilityLabel="Volver a hoy"
                      onPress={() => setSelection(undefined)}
                    />
                  </View>
                  <View>
                    {currentPayments.map((payout) => {
                      const status = statusFor(payout)
                      const date = status?.scheduled?.dateISO ?? payout.payDateISO
                      const detail = [
                        statusLabel(payout, status),
                        formatSpanishDate(
                          date,
                          date.slice(0, 4) === timeline.dateISO.slice(0, 4) ? 'short' : 'medium',
                        ),
                        status?.manualOverride && status.scheduled
                          ? `Editado a ${formatCOP(status.scheduled.amount)}`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                      return (
                        <AccrualRow
                          key={payout.periodKey}
                          payout={payout}
                          detail={detail}
                          warning={statusTone(payout, status) === 'warning'}
                          onPress={() =>
                            navigation.navigate('PrestacionDetalleSheet', {
                              periodKey: payout.periodKey,
                            })
                          }
                        />
                      )
                    })}
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      {currentPayments.length === 0
                        ? 'Aún no hay periodos causados con este salario y esta fecha de ingreso.'
                        : 'El acumulado incluye lo ya recibido y las cesantías destinadas al fondo.'}
                    </Text>
                  </View>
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
                  <Divider />
                  {next ? (
                    <PayrollRow
                      icon="calendarCheck"
                      title={
                        isPartial(next)
                          ? 'Pendiente de recibir'
                          : next.payout.concept === 'intereses'
                            ? 'Próximos intereses'
                            : 'Próxima prima'
                      }
                      detail={[
                        formatSpanishDate(nextDateFor(next)),
                        statusLabel(next.payout, next),
                        next.scheduled?.manualOverride ? 'Monto editado' : undefined,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      amount={
                        isPartial(next)
                          ? next.missingAmount
                          : next.scheduled?.manualOverride
                            ? next.scheduled.amount
                            : next.payout.amount
                      }
                      highlight
                      onPress={() =>
                        navigation.navigate('PrestacionDetalleSheet', {
                          periodKey: next.payout.periodKey,
                        })
                      }
                    />
                  ) : (
                    <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                      Sin pagos próximos
                    </Text>
                  )}
                  <Button title="Actualizar agenda" fullWidth onPress={sync} />
                  {message?.scope === 'sync' ? <InlineNotice message={message.text} /> : null}
                </View>
                <View layout={{ gap: spacing.sm, ...(split ? { flex: 1 } : {}) }}>
                  {split ? null : <Divider />}
                  <Text {...typography.headlineMd} color={colors.onSurface}>
                    Calculadoras
                  </Text>
                  <View>
                    <PayrollRow
                      icon="wallet"
                      title="Salario neto"
                      amount={calculation.netSalary.net}
                      onPress={() => navigation.navigate('SalarioNetoSheet')}
                    />
                    <PayrollRow
                      icon="clock"
                      title="Horas extra y recargos"
                      onPress={() => navigation.navigate('HorasExtraSheet')}
                    />
                    <PayrollRow
                      icon="sun"
                      title="Vacaciones"
                      detail={`${calculation.vacations.balanceDays.toFixed(1)} días hábiles`}
                      amount={calculation.vacations.amount}
                      onPress={() => navigation.navigate('VacacionesSheet')}
                    />
                    <PayrollRow
                      icon="receipt"
                      title="Liquidación final"
                      onPress={() => navigation.navigate('LiquidacionSheet')}
                    />
                  </View>
                  <Divider />
                  <Text {...typography.headlineMd} color={colors.onSurface}>
                    Tu trabajo
                  </Text>
                  <View layout={{ gap: spacing.xs }}>
                    <PayrollRow
                      icon="briefcase"
                      title="Salario mensual bruto"
                      detail={
                        currentChange
                          ? `Desde ${formatSpanishDate(currentChange.effectiveFromISO, 'short')}`
                          : historyEntries.length > 0
                            ? historySubtitle
                            : undefined
                      }
                      amount={calculation.base.monthlySalary}
                    />
                    <Text
                      {...typography.bodySm}
                      font={fonts.tabularRegular}
                      color={colors.onSurfaceVariant}
                    >
                      {'Auxilio ' +
                        formatCOP(calculation.base.transportAllowance) +
                        ' · Base de prestaciones ' +
                        formatCOP(calculation.base.prestacionesBase)}
                    </Text>
                  </View>
                  <Divider />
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
                    {message?.scope === 'schedule' ? <InlineNotice message={message.text} /> : null}
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.labelSm.fontSize}
                    lineHeight={typography.labelSm.lineHeight}
                    fontWeight={typography.labelSm.fontWeight}
                  >
                    Cálculo orientativo basado en el Código Sustantivo del Trabajo. Revisa siempre
                    tu nómina y los decretos del año.
                  </Text>
                </View>
              </View>
            </ConnectedSurface>
          </ScrollViewContent>
        </ScrollView>
      </View>
      {configuredTopBar}
    </View>
  )
}
