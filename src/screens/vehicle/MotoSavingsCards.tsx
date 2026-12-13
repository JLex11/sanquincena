import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Badge, Button, Card, EnteringView, ProgressBar } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { VehicleSavingsItem, VehicleSavingsPlan } from '../../domain/vehicles'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useTheme } from '../../theme/tokens'

export function MotoAmount({
  label,
  amount,
  strong = false,
}: {
  label: string
  amount: number
  strong?: boolean
}) {
  const { colors, spacing, typography, fonts } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Text
        color={strong ? colors.onSurface : colors.onSurfaceVariant}
        {...(strong ? typography.titleMd : typography.bodyMd)}
        layout={{ flex: 1 }}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        {...typography.titleMd}
        font={fonts.tabularBold}
        layout={{ maxWidth: '60%' }}
      >
        {formatCOP(amount)}
      </Text>
    </View>
  )
}

function SavingsDue({ item }: { item: VehicleSavingsItem }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, spacing, typography } = useTheme()
  const occurrenceKey = `${item.ruleId}:${item.occurrenceDateISO}`
  const ready = item.remaining === 0
  const urgent = item.immediate > 0
  const linked = item.goalId !== undefined
  const progress = item.amount > 0 ? Math.min(1, item.saved / item.amount) : 1
  const showPay = item.daysUntil <= 0 || ready
  const configure = () =>
    navigation.navigate('MotoAhorroSheet', { mode: 'configure', ruleId: item.ruleId })
  return (
    <Card
      variant={item.overdue ? 'error' : 'surface'}
      padding={spacing.lg}
      layout={{ gap: spacing.sm }}
    >
      <MotoAmount label={item.title} amount={item.amount} strong />
      <Text
        color={item.overdue ? colors.onErrorContainer : colors.onSurfaceVariant}
        {...typography.bodySm}
      >
        {`${item.overdue ? 'Venció' : 'Pago'} · ${formatSpanishDate(item.dueDateISO)}`}
      </Text>
      <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
        {`Tener listo el ${formatSpanishDate(item.targetDateISO)}`}
      </Text>
      {item.overdue || ready || urgent || !linked ? (
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {item.overdue ? <Badge tone="error" label="Vencido" size="sm" /> : null}
          {ready ? (
            <Badge tone="primary" label="Dinero listo" size="sm" />
          ) : urgent ? (
            <Badge tone="warning" label="Completar hoy" size="sm" />
          ) : null}
          {!linked ? <Badge tone="neutral" label="Sin meta" size="sm" /> : null}
        </View>
      ) : null}
      {linked ? (
        <>
          <ProgressBar value={progress} />
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {`${formatCOP(item.saved)} reservados · ${Math.floor(progress * 100)} %`}
          </Text>
        </>
      ) : null}
      {!ready ? (
        <>
          <Text {...typography.bodyMd} color={colors.onSurface}>
            {`Faltan ${formatCOP(item.remaining)} · ${item.paydaysRemaining} ${item.paydaysRemaining === 1 ? 'cobro' : 'cobros'}`}
          </Text>
          {!urgent ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {item.nextContribution > 0
                ? `En el próximo cobro · ${formatCOP(item.nextContribution)}`
                : 'Aporte de hoy cubierto'}
            </Text>
          ) : null}
        </>
      ) : null}
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        {showPay ? (
          <Button
            title="Marcar como pagado"
            accessibilityLabel={`Marcar ${item.title} como pagado`}
            size="sm"
            variant="primary"
            onPress={() =>
              root.navigate('MarcarPagoSheet', {
                occurrenceKey,
                fallbackTitle: item.title,
                fallbackAmount: item.amount,
                fallbackDateISO: item.dueDateISO,
              })
            }
          />
        ) : null}
        {!ready ? (
          <Button
            title={linked ? 'Aportar' : 'Crear meta'}
            accessibilityLabel={`${linked ? 'Aportar a' : 'Crear meta para'} ${item.title}`}
            size="sm"
            variant={showPay ? 'ghost' : 'secondary'}
            onPress={
              linked
                ? () =>
                    navigation.navigate('MotoAhorroSheet', {
                      mode: 'contribute',
                      ruleId: item.ruleId,
                    })
                : configure
            }
          />
        ) : null}
        {!item.overdue ? (
          <Button
            title="Ver detalle"
            accessibilityLabel={`Ver detalle de ${item.title}`}
            size="sm"
            variant="ghost"
            onPress={() => navigation.navigate('MovimientoDetalle', { occurrenceKey })}
          />
        ) : null}
        {linked ? (
          <Button
            title="Editar meta"
            accessibilityLabel={`Editar meta de ${item.title}`}
            size="sm"
            variant="ghost"
            onPress={configure}
          />
        ) : null}
      </View>
    </Card>
  )
}

export function MotoSavingsCards({ plan }: { plan: VehicleSavingsPlan }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, spacing, typography, fonts } = useTheme()
  if (plan.items.length === 0)
    return (
      <Card layout={{ gap: spacing.sm }}>
        <Text color={colors.onSurface} {...typography.titleLg}>
          Sin pagos programados
        </Text>
        <Text color={colors.onSurfaceVariant} {...typography.bodyMd}>
          Agrega un documento o un mantenimiento con fecha para calcular cuánto apartar en cada
          cobro.
        </Text>
        <Button
          title="Programar un gasto"
          variant="secondary"
          onPress={() => navigation.navigate('MotoGastoSheet', {})}
        />
      </Card>
    )
  const urgent = plan.immediate > 0
  const ready = plan.items.every((item) => item.remaining === 0)
  const amount = urgent ? plan.immediate : plan.nextContribution
  const items = plan.items.filter((item) => (urgent ? item.immediate : item.nextContribution) > 0)
  const unlinked = plan.items.some((item) => !item.goalId)
  const canContribute = items.some((item) => item.goalId !== undefined)
  const payday = formatSpanishDate(plan.nextPaydayISO)
  return (
    <>
      <EnteringView>
        <Card
          variant={urgent ? 'warning' : 'surface'}
          padding={spacing.lg}
          layout={{ gap: spacing.sm }}
        >
          <Text {...typography.titleLg} color={colors.onSurface}>
            {urgent
              ? 'Necesitas completar hoy'
              : ready
                ? 'Dinero listo'
                : amount === 0
                  ? 'Aporte de hoy cubierto'
                  : 'Tu próximo aporte'}
          </Text>
          {amount > 0 ? (
            <Text {...typography.headlineLg} font={fonts.tabularBold} color={colors.onSurface}>
              {formatCOP(amount)}
            </Text>
          ) : null}
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {urgent
              ? 'No quedan cobros antes de la fecha objetivo de estos pagos.'
              : ready
                ? 'Ya tienes lo necesario para tus próximos pagos. Regístralos cuando los hagas.'
                : amount > 0
                  ? `Para el ${payday}`
                  : 'Tu ahorro se actualizará en el siguiente cobro.'}
          </Text>
          {items.map((item) => (
            <MotoAmount
              key={item.ruleId}
              label={item.title}
              amount={urgent ? item.immediate : item.nextContribution}
            />
          ))}
          {urgent && plan.nextContribution > 0 ? (
            <MotoAmount
              label={`Próximo aporte · ${payday}`}
              amount={plan.nextContribution}
              strong
            />
          ) : null}
          {unlinked ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Los gastos sin meta se calculan sin ahorro previo. Vincula una meta para poder
              aportar.
            </Text>
          ) : null}
          {plan.estimated ? (
            <Button
              title="Cobro estimado · Configurar días"
              variant="secondary"
              onPress={() => root.navigate('DiasPagoSheet')}
            />
          ) : null}
          <Button
            title="Ver cálculo"
            variant="ghost"
            onPress={() => navigation.navigate('MotoAhorroSheet', { mode: 'calculation' })}
          />
          {canContribute ? (
            <Button
              title={urgent ? 'Completar ahorro' : 'Apartar dinero'}
              variant="primary"
              onPress={() => navigation.navigate('MotoAhorroSheet', { mode: 'contribute' })}
            />
          ) : null}
          {unlinked ? (
            <Button
              title="Configurar metas de ahorro"
              variant={canContribute ? 'secondary' : 'primary'}
              onPress={() => navigation.navigate('MotoAhorroSheet', { mode: 'configure' })}
            />
          ) : null}
        </Card>
      </EnteringView>
      <Text color={colors.onSurface} {...typography.titleLg}>
        Vencimientos y ahorro
      </Text>
      {plan.items.map((item) => (
        <SavingsDue item={item} key={item.ruleId} />
      ))}
    </>
  )
}
