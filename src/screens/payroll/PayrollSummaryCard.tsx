import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../assets/icons'
import { Badge, Button, Card } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'

function AmountCell({ label, amount, detail }: { label: string; amount: number; detail?: string }) {
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View layout={{ flex: 1, gap: spacing.xxs }}>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        font={fonts.tabularBold}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(amount)}
      </Text>
      {detail ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.labelSm.fontSize}
          lineHeight={typography.labelSm.lineHeight}
          fontWeight={typography.labelSm.fontWeight}
          numberOfLines={1}
        >
          {detail}
        </Text>
      ) : null}
    </View>
  )
}

export function PayrollSummaryCard({ compact = false }: { compact?: boolean }) {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const { colors, spacing, typography } = useTheme()

  const openSetup = () =>
    navigation.navigate('PrestacionesConfigSheet', { firstRun: !view.isConfigured })

  if (!view.isConfigured || !view.calculation) {
    if (!view.hasDetectedSalary && !view.isConfigured) return null
    return (
      <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.sm }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Icon
            name="sparkle"
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.primary }}
          />
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            Calcula tus prestaciones
          </Text>
        </View>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {view.hasDetectedSalary
            ? `Detectamos un salario de ${formatCOP(view.detectedMonthly)}/mes. Estimamos prima, cesantías, intereses y vacaciones sin volver a pedirte el dato.`
            : 'Registra tu salario en Plata → Ingresos y gastos o escríbelo aquí para estimar prima, cesantías, intereses y vacaciones.'}
        </Text>
        <Button
          title={view.hasDetectedSalary ? 'Calcular prestaciones' : 'Configurar prestaciones'}
          variant="secondary"
          size="sm"
          layout={{ alignSelf: 'flex-start' }}
          onPress={openSetup}
        />
      </Card>
    )
  }

  const calculation = view.calculation
  if (calculation.base.monthlySalary <= 0) {
    return (
      <Card variant="warning" padding={spacing.lg} layout={{ gap: spacing.sm }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
        >
          Completa tu salario
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          No encontramos una regla de salario válida. Escribe el valor mensual para calcular tus
          prestaciones.
        </Text>
        <Button
          title="Ajustar prestaciones"
          variant="secondary"
          size="sm"
          layout={{ alignSelf: 'flex-start' }}
          onPress={openSetup}
        />
      </Card>
    )
  }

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
  const nextAmount =
    next && isPartial(next)
      ? next.missingAmount
      : next?.scheduled?.manualOverride && next.scheduled
        ? next.scheduled.amount
        : (next?.payout.amount ?? 0)
  const nextDateISO = next ? nextDateFor(next) : undefined
  const nextLabel = next
    ? `${next.payout.periodLabel} · ${formatSpanishDate(nextDateISO ?? calculation.asOfISO, 'short')}`
    : 'Sin pagos pendientes en el horizonte'
  const nextBadge = next
    ? isPartial(next)
      ? 'Recibido parcial'
      : next.missingRule || next.dismissed
        ? 'Falta agendar'
        : next.scheduled
          ? 'Agendado'
          : undefined
    : undefined
  const amountFor = (payout: typeof calculation.current.primaJunio) => {
    const status = view.statuses.find((item) => item.payout.periodKey === payout.periodKey)
    return status?.manualOverride && status.scheduled ? status.scheduled.amount : payout.amount
  }

  if (compact) {
    return (
      <Card variant="surface" padding={0}>
        <Button
          variant="ghost"
          fullWidth
          title={`Prestaciones · ${next ? `Próximo ${formatCOP(nextAmount)}` : 'Ver detalle'}`}
          accessibilityLabel={`Prestaciones. ${nextLabel}. Abrir detalle`}
          leftIcon={
            <Icon
              name="wallet"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{ tintColor: colors.primary }}
            />
          }
          rightIcon={
            <Icon
              name="arrow"
              resizeMode="contain"
              layout={{ width: 14, height: 14 }}
              style={{ tintColor: colors.onSurfaceVariant }}
            />
          }
          onPress={() => navigation.navigate('Prestaciones')}
          layout={{ justifyContent: 'space-between', paddingHorizontal: spacing.md }}
        />
      </Card>
    )
  }

  return (
    <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 }}>
          <Icon
            name="wallet"
            resizeMode="contain"
            layout={{ width: 18, height: 18 }}
            style={{ tintColor: colors.primary }}
          />
          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {`Prestaciones ${calculation.currentYear}`}
          </Text>
          {nextBadge ? (
            <Badge
              label={nextBadge}
              tone={
                nextBadge === 'Falta agendar' || nextBadge === 'Recibido parcial'
                  ? 'warning'
                  : 'primary'
              }
              size="sm"
            />
          ) : null}
        </View>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <Button title="Ajustar" variant="subtle" size="sm" onPress={openSetup} />
          <Button
            title="Ver"
            variant="secondary"
            size="sm"
            onPress={() => navigation.navigate('Prestaciones')}
          />
        </View>
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={2}
      >
        {next ? `Próximo: ${nextLabel} · ${formatCOP(nextAmount)}` : nextLabel}
      </Text>

      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <AmountCell
          label="Prima jun"
          amount={amountFor(calculation.current.primaJunio)}
          detail={formatSpanishDate(calculation.current.primaJunio.payDateISO, 'short')}
        />
        <AmountCell
          label="Prima dic"
          amount={amountFor(calculation.current.primaDiciembre)}
          detail={formatSpanishDate(calculation.current.primaDiciembre.payDateISO, 'short')}
        />
      </View>
      <View layout={{ flexDirection: 'row', gap: spacing.md }}>
        <AmountCell
          label="Cesantías"
          amount={amountFor(calculation.current.cesantias)}
          detail="No mueven tu liquidez"
        />
        <AmountCell
          label="Intereses"
          amount={amountFor(calculation.current.intereses)}
          detail={formatSpanishDate(calculation.current.intereses.payDateISO, 'short')}
        />
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
      >
        {`Vacaciones causadas: ${calculation.vacations.balanceDays.toFixed(1)} días · ${formatCOP(calculation.vacations.amount)}`}
      </Text>
    </Card>
  )
}
