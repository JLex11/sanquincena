import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../assets/icons'
import { Button, FloatingPill } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { VehicleSavingsPlan } from '../../domain/vehicles'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useTheme } from '../../theme/tokens'

export function MotoAporte({
  plan,
  compact,
  onExpand,
}: {
  plan: VehicleSavingsPlan
  compact: boolean
  onExpand: () => void
}) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, typography, spacing, fonts, fontScale } = useTheme()
  const urgent = plan.immediate > 0
  const amount = urgent ? plan.immediate : plan.nextContribution
  const ready = plan.items.every((i) => i.remaining === 0)
  const pending = plan.items.filter((i) => (urgent ? i.immediate : i.nextContribution) > 0)
  const unlinked = plan.items.some((i) => !i.goalId)
  const canContribute = pending.some((i) => i.goalId)
  const date = formatSpanishDate(plan.nextPaydayISO, 'short').toLowerCase()
  const month = formatSpanishDate(plan.nextPaydayISO, 'monthYear').split(' ')[0]?.toLowerCase()
  const title = urgent
    ? 'Te falta para hoy'
    : ready
      ? 'Dinero listo'
      : amount === 0
        ? 'Aporte de hoy cubierto'
        : `Tu aporte del ${Number(plan.nextPaydayISO.slice(-2))} de ${month}`
  const arrow = (
    <Icon
      name="arrow"
      resizeMode="contain"
      layout={{ width: 16, height: 16 }}
      style={{ tintColor: colors.primary }}
    />
  )
  const calculation = () => navigation.navigate('MotoAhorroSheet', { mode: 'calculation' })
  const summary = (label: string, value: number, action: () => void) => (
    <FloatingPill
      surface={false}
      layout={{ height: 60 }}
      accessibilityLabel={`${label}, ${formatCOP(value)}. Ver aporte`}
      onPress={action}
    >
      <View layout={{ flex: 1, flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
        <Text layout={{ flex: 1 }} {...typography.labelLg} color={colors.onSurfaceVariant}>
          {label}
        </Text>
        <Text
          {...typography.titleLg}
          layout={{ maxWidth: '55%' }}
          font={fonts.tabularBold}
          color={urgent && compact ? colors.onWarningContainer : colors.primary}
        >
          {formatCOP(value)}
        </Text>
        {arrow}
      </View>
    </FloatingPill>
  )
  if (!plan.items.length)
    return compact ? null : (
      <View layout={{ gap: spacing.md, paddingVertical: spacing.xl }}>
        <Text {...typography.headlineMd} textAlign="center" color={colors.onSurface}>
          Sin pagos programados
        </Text>
        <Text {...typography.bodyMd} textAlign="center" color={colors.onSurfaceVariant}>
          Agrega un documento o mantenimiento con fecha para calcular cuánto apartar en cada cobro.
        </Text>
        <Button
          title="Programar un gasto"
          onPress={() => navigation.navigate('MotoGastoSheet', {})}
        />
      </View>
    )
  if (compact) return summary(urgent || !amount ? title : `Aporte del ${date}`, amount, onExpand)
  const first = pending[0]
  const dueDate = first ? formatSpanishDate(first.dueDateISO, 'short').toLowerCase() : ''
  const explanation = urgent
    ? first && pending.length === 1
      ? `${first.title} · ${first.overdue ? `venció el ${dueDate}` : first.daysUntil === 1 ? 'vence mañana' : `vence el ${dueDate}`}`
      : `${pending.length} pagos necesitan fondos antes del próximo cobro.`
    : ready
      ? 'Registra los pagos cuando los hagas.'
      : amount === 0
        ? 'Tu ahorro se actualizará en el siguiente cobro.'
        : undefined
  const value = formatCOP(amount)
  const scaledLength = value.length * fontScale
  return (
    <View
      layout={{
        paddingTop: spacing.xl,
        paddingBottom: urgent && plan.nextContribution > 0 ? 0 : spacing.xl,
        gap: spacing.sm,
      }}
    >
      <View
        layout={{
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          gap: spacing.sm,
        }}
      >
        {urgent ? (
          <Icon
            name="alert"
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: colors.onWarningContainer }}
          />
        ) : null}
        <Text
          {...typography.titleLg}
          color={urgent ? colors.onWarningContainer : colors.onSurfaceVariant}
          textAlign="center"
        >
          {title}
        </Text>
      </View>
      {amount > 0 ? (
        <Text
          {...(scaledLength > 13
            ? typography.headlineLg
            : scaledLength > 10
              ? typography.displayLgMobile
              : scaledLength > 8
                ? typography.displayLg
                : typography.displayXl)}
          font={fonts.tabularBold}
          color={colors.onSurface}
          textAlign="center"
        >
          {value}
        </Text>
      ) : null}
      {explanation ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant} textAlign="center">
          {explanation}
        </Text>
      ) : null}
      {plan.estimated ? (
        <Button
          title="Cobro estimado · Configurar días"
          variant="ghost"
          onPress={() => root.navigate('DiasPagoSheet')}
        />
      ) : null}
      {!urgent || !plan.nextContribution ? (
        <Button title="Ver cálculo" rightIcon={arrow} variant="ghost" onPress={calculation} />
      ) : null}
      {canContribute ? (
        <Button
          size="lg"
          title={urgent ? 'Completar ahorro' : 'Apartar dinero'}
          onPress={() => navigation.navigate('MotoAhorroSheet', { mode: 'contribute' })}
        />
      ) : null}
      {unlinked ? (
        <Button
          title="Configurar metas de ahorro"
          variant={canContribute ? 'ghost' : 'primary'}
          onPress={() => navigation.navigate('MotoAhorroSheet', { mode: 'configure' })}
        />
      ) : null}
      {urgent && plan.nextContribution > 0
        ? summary(`Próximo aporte · ${date}`, plan.nextContribution, calculation)
        : null}
    </View>
  )
}
