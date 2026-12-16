import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Badge, Button, Card, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import type { MovementDraft } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'

const CONCEPT_COPY: Record<string, { title: string; formula: string; legal: string }> = {
  prima_junio: {
    title: 'Prima de servicios · junio',
    formula: 'Base × días del semestre ÷ 360',
    legal:
      'Equivale a 30 días de salario al año, pagados en dos cuotas. La de junio se paga a más tardar el 30 de junio.',
  },
  prima_diciembre: {
    title: 'Prima de servicios · diciembre',
    formula: 'Base × días del semestre ÷ 360',
    legal:
      'La segunda cuota se paga a más tardar el 20 de diciembre. Incluye salario, pagos variables habituales y auxilio de transporte cuando aplica.',
  },
  cesantias: {
    title: 'Cesantías',
    formula: 'Base × días del año ÷ 360',
    legal:
      'Equivale a un salario al año y se consigna al fondo antes del 14 de febrero del año siguiente. No mueve tu liquidez.',
  },
  intereses: {
    title: 'Intereses a las cesantías',
    formula: 'Cesantías × días del año × 12% ÷ 360',
    legal: 'Se pagan directamente al trabajador antes del 31 de enero. No se consignan al fondo.',
  },
}

function Row({ label, value }: { label: string; value: string }) {
  const { adaptive } = useAdaptiveLayout()
  const { colors, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={adaptive ? undefined : 1}
        layout={adaptive ? { flexShrink: 1 } : undefined}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
        textAlign="end"
      >
        {value}
      </Text>
    </View>
  )
}

export function PrestacionDetalleSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'PrestacionDetalleSheet'>>()
  const view = usePayrollView()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { savePayroll, patchPayrollSchedule, syncPayrollSchedule, setPayrollCesantiaAcknowledged } =
    useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const status = view.statuses.find((item) => item.payout.periodKey === route.params.periodKey)

  if (!view.isConfigured || !status) {
    return (
      <SheetFormLayout title="Prestación" onClose={() => navigation.goBack()}>
        <EmptyStateCard
          title="Prestación no encontrada"
          description="Vuelve a la pantalla de prestaciones y elige un pago de la lista."
          primaryAction={{ label: 'Cerrar', onPress: () => navigation.goBack() }}
        />
      </SheetFormLayout>
    )
  }

  const profile = view.profile!
  const payout = status.payout
  const copy = CONCEPT_COPY[payout.concept]
  const isCesantias = payout.concept === 'cesantias'
  const isPaid = status.paid
  const isPast = payout.payDateISO < todayISO
  const conceptKey = payout.concept === 'intereses' ? 'intereses' : 'prima'
  const conceptEnabled = profile.schedule[conceptKey]
  // Once money moved, the frozen snapshot total is the truth (it survives
  // later salary/rule edits); before that, manual override or calculation.
  const displayAmount =
    status.receivedAmount > 0 || status.paid
      ? status.programmedAmount
      : status.manualOverride && status.scheduled
        ? status.scheduled.amount
        : payout.amount
  const displayDateISO = status.scheduled?.dateISO ?? payout.payDateISO
  const pocketId = state.pockets.some(
    (pocket) => pocket.id === profile.schedule.pocketId && pocket.archived !== true,
  )
    ? profile.schedule.pocketId
    : 'operating'
  const recordPast = () => {
    const draft: MovementDraft = {
      kind: 'income',
      title: payout.periodLabel,
      amount: displayAmount,
      frequency: 'once',
      startDateISO: displayDateISO,
      category: 'Prestaciones',
      pocketId,
      provenance: {},
      ambiguousAmount: false,
    }
    navigation.navigate('MovimientoFormSheet', { draft })
  }
  const reagendar = () => {
    const saved = savePayroll({
      scheduled: profile.scheduled.filter((entry) => entry.periodKey !== payout.periodKey),
      dismissedPeriodKeys: profile.dismissedPeriodKeys.filter((key) => key !== payout.periodKey),
    })
    if (!saved) return
    if (!conceptEnabled) patchPayrollSchedule({ [conceptKey]: true })
    syncPayrollSchedule()
  }
  const statusText = isCesantias
    ? isPaid
      ? 'Consignada'
      : 'Pendiente'
    : isPaid
      ? 'Recibido'
      : status.receivedAmount > 0
        ? 'Recibido parcial'
        : status.missingRule || status.dismissed
          ? 'Falta agendar'
          : status.scheduled
            ? 'Agendado'
            : 'Sin agendar'

  return (
    <SheetFormLayout
      title={copy.title}
      subtitle={`${formatCOP(displayAmount)} · ${formatSpanishDate(displayDateISO, 'medium')}`}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ gap: spacing.sm }}>
          <View layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <Button title="Cerrar" variant="ghost" onPress={() => navigation.goBack()} />
            <View layout={{ flex: 1 }}>
              {isCesantias ? (
                <Button
                  title={isPaid ? 'Desmarcar consignación' : 'Marcar como consignada'}
                  variant="primary"
                  fullWidth
                  onPress={() => {
                    setPayrollCesantiaAcknowledged(payout.periodKey, !isPaid)
                  }}
                />
              ) : status.rule && status.scheduled && !isPaid ? (
                <View layout={{ gap: spacing.sm }}>
                  <Button
                    title={status.receivedAmount > 0 ? 'Registrar resto' : 'Registrar pago parcial'}
                    variant="primary"
                    fullWidth
                    onPress={() =>
                      navigation.navigate('PagoParcialSheet', {
                        occurrenceKey: `${status.rule!.id}:${status.rule!.startDateISO}`,
                      })
                    }
                  />
                </View>
              ) : status.missingRule || status.dismissed ? (
                <Button
                  title={isPast ? 'Registrar ingreso' : 'Reagendar este pago'}
                  variant="primary"
                  fullWidth
                  onPress={isPast ? recordPast : reagendar}
                />
              ) : isPast && !status.scheduled && !isPaid ? (
                <Button
                  title="Registrar ingreso"
                  variant="primary"
                  fullWidth
                  onPress={recordPast}
                />
              ) : (
                <Button
                  title={status.scheduled ? 'Actualizar agenda' : 'Agendar pagos'}
                  variant="primary"
                  fullWidth
                  onPress={() => {
                    if (!conceptEnabled) patchPayrollSchedule({ [conceptKey]: true })
                    syncPayrollSchedule()
                  }}
                />
              )}
            </View>
          </View>
          {isPast && !status.scheduled && !isPaid && !isCesantias ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
            >
              Este pago ya pasó. Regístralo como ingreso si lo recibiste; no se puede agendar en el
              pasado.
            </Text>
          ) : null}
        </View>
      }
    >
      <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            {formatCOP(displayAmount)}
          </Text>
          <Badge
            label={statusText}
            tone={
              isPaid
                ? 'primary'
                : status.receivedAmount > 0 || status.missingRule || status.dismissed
                  ? 'warning'
                  : 'neutral'
            }
            size="sm"
          />
        </View>
        <Row label="Base de cálculo" value={formatCOP(payout.base)} />
        <Row label="Días del periodo" value={`${payout.daysWorked} de ${payout.totalDays}`} />
        <Row label="Devengado hasta hoy" value={formatCOP(payout.accruedToDate)} />
        <Row
          label="Periodo"
          value={`${formatSpanishDate(payout.accrualStartISO, 'short')} – ${formatSpanishDate(payout.accrualEndISO, 'short')}`}
        />
        <Row
          label={isCesantias ? 'Consignación' : 'Fecha de pago'}
          value={formatSpanishDate(displayDateISO, 'medium')}
        />
        {status.receivedAmount > 0 ? (
          <Row label="Recibido" value={formatCOP(status.receivedAmount)} />
        ) : null}
        {status.receivedAmount > 0 ? (
          <Row label="Falta" value={formatCOP(status.missingAmount)} />
        ) : null}
        {status.missingDateISO && status.missingDateISO !== displayDateISO ? (
          <Row
            label="Corrección esperada"
            value={formatSpanishDate(status.missingDateISO, 'medium')}
          />
        ) : null}
        <Row label="Fórmula" value={copy.formula} />
        {status.rule ? (
          <Row
            label="Movimiento programado"
            value={`${status.rule.title}${status.manualOverride ? ' · editada' : ''}`}
          />
        ) : null}
        {status.manualOverride && status.scheduled ? (
          <Row
            label="Monto agendado"
            value={`${formatCOP(status.scheduled.amount)} · calculado ${formatCOP(payout.amount)}`}
          />
        ) : null}
        {isCesantias && status.cesantiasAcknowledgedAt ? (
          <Row
            label="Consignada el"
            value={formatSpanishDate(status.cesantiasAcknowledgedAt, 'medium')}
          />
        ) : null}
      </Card>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        {copy.legal}
      </Text>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
      >
        Estimación orientativa. Confirma el valor con tu empleador o fondo.
      </Text>
    </SheetFormLayout>
  )
}
