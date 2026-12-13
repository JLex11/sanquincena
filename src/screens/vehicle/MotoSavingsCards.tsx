import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../assets/icons'
import { Button, ProgressBar } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { MovementRule } from '../../domain/types'
import type { VehicleSavingsItem, VehicleSavingsPlan } from '../../domain/vehicles'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { VEHICLE_KIND_ICONS } from './motoIcons'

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

function SavingsDue({ item, payday }: { item: VehicleSavingsItem; payday: string }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { colors, spacing, typography, fonts, radii } = useTheme()
  const open = () => navigation.navigate('MotoDetalleSheet', { ruleId: item.ruleId })
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: open,
    enabled: true,
    pressedScale: 0.985,
  })
  const urgent = item.immediate > 0
  const ready = item.remaining === 0
  const accent = item.overdue ? colors.error : urgent ? colors.onWarningContainer : colors.primary
  const date = formatSpanishDate(item.dueDateISO, 'short').toLowerCase()
  const due = item.overdue
    ? `Venció el ${date}`
    : item.daysUntil === 0
      ? 'Vence hoy'
      : item.daysUntil === 1
        ? 'Vence mañana'
        : `Vence el ${date}`
  const amount = item.immediate || item.nextContribution
  const contribution = ready ? 'Dinero listo' : amount === 0 ? 'Aporte cubierto' : formatCOP(amount)
  const when = urgent ? 'hoy' : `el ${payday}`
  const progress = item.amount > 0 ? item.saved / item.amount : 1
  const saved = `${formatCOP(item.saved)} de ${formatCOP(item.amount)} ahorrados`
  const status = item.goalId ? saved : `Sin meta · ${formatCOP(item.amount)} por pagar`
  useAccessibility(
    viewRef,
    `${item.title}. ${due}. ${contribution}${amount > 0 ? ` ${when}` : ''}. ${status}. Ver detalle`,
    'button',
    true,
    false,
    open,
  )
  return (
    <View>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: spacing.lg,
          gap: spacing.md,
        }}
      >
        <View
          layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          style={{
            background: item.overdue
              ? colors.errorContainer
              : urgent
                ? colors.warningContainer
                : colors.primaryContainer,
            cornerRadius: radii.full,
          }}
        >
          <Icon
            name={VEHICLE_KIND_ICONS[item.expenseKind ?? 'otro']}
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: accent }}
          />
        </View>
        <View layout={{ flex: 1, gap: spacing.xs }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text
              {...typography.titleMd}
              color={colors.onSurface}
              layout={{ flex: 1 }}
              numberOfLines={2}
            >
              {item.title}
            </Text>
            <Text
              {...(amount > 0 && contribution.length <= 10
                ? typography.titleLg
                : typography.titleMd)}
              font={amount > 0 ? fonts.tabularBold : undefined}
              color={accent}
              layout={{ maxWidth: '60%' }}
            >
              {contribution}
            </Text>
          </View>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text
              {...typography.bodySm}
              color={item.overdue ? colors.error : colors.onSurfaceVariant}
              layout={{ flex: 1 }}
            >
              {due}
            </Text>
            {amount > 0 ? (
              <Text {...typography.bodySm} color={accent}>
                {when}
              </Text>
            ) : null}
          </View>
          <ProgressBar
            value={progress}
            tone={item.overdue ? 'error' : urgent ? 'warning' : 'primary'}
            layout={{ marginTop: spacing.xxs, marginBottom: spacing.xxs }}
          />
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {status}
          </Text>
        </View>
        <Icon
          name="arrow"
          resizeMode="contain"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
      </View>
      <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
    </View>
  )
}

function CalendarLink() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { colors, spacing, typography } = useTheme()
  const open = () => navigation.navigate('MotoCalendarioSheet')
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: open,
    enabled: true,
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, 'Calendario de pagos', 'button', true, false, open)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 58, gap: spacing.md }}
    >
      <Icon
        name="calendar"
        resizeMode="contain"
        layout={{ width: 20, height: 20 }}
        style={{ tintColor: colors.primary }}
      />
      <Text {...typography.titleMd} color={colors.onSurface} layout={{ flex: 1 }}>
        Calendario de pagos
      </Text>
      <Icon
        name="arrow"
        resizeMode="contain"
        layout={{ width: 16, height: 16 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </View>
  )
}

function PaidMaintenance({ rules }: { rules: readonly MovementRule[] }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { paidOccurrenceKeys, paidOccurrenceSnapshots } = useFinancialState()
  const { colors, spacing, typography } = useTheme()
  const paid = rules.filter(
    (rule) =>
      rule.vehicleExpenseKind === 'mantenimiento' &&
      rule.frequency === 'once' &&
      paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true,
  )
  if (!paid.length) return null
  return (
    <View layout={{ gap: spacing.md, paddingTop: spacing.lg }}>
      <Text {...typography.headlineMd} color={colors.onSurface}>
        Mantenimientos pagados
      </Text>
      {paid.map((rule) => (
        <View key={rule.id} layout={{ gap: spacing.xs }}>
          <MotoAmount
            label={rule.title}
            amount={Math.abs(
              paidOccurrenceSnapshots?.[`${rule.id}:${rule.startDateISO}`]?.amount ?? rule.amount,
            )}
          />
          <Button
            title="Programar el siguiente"
            variant="secondary"
            accessibilityLabel={`Programar el siguiente mantenimiento de ${rule.title}`}
            onPress={() =>
              navigation.navigate('MotoGastoSheet', {
                presetId: 'mantenimiento',
                scheduled: true,
                title: rule.title,
                amount: rule.amount,
                ...(rule.savingsLeadDays !== undefined
                  ? { savingsLeadDays: rule.savingsLeadDays }
                  : {}),
              })
            }
          />
        </View>
      ))}
    </View>
  )
}

export function MotoSavingsCards({
  plan,
  rules,
}: {
  plan: VehicleSavingsPlan
  rules: readonly MovementRule[]
}) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { colors, spacing, typography } = useTheme()
  const payday = formatSpanishDate(plan.nextPaydayISO, 'short').toLowerCase()
  return (
    <View>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 50 }}>
        <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
          Vencimientos
        </Text>
        <Button
          variant="ghost"
          title="Añadir gasto"
          layout={{ paddingHorizontal: 0, minHeight: 44 }}
          leftIcon={
            <Icon
              name="plus"
              resizeMode="contain"
              layout={{ width: 14, height: 14 }}
              style={{ tintColor: colors.primary }}
            />
          }
          onPress={() => navigation.navigate('MotoGastoSheet', {})}
        />
      </View>
      {plan.items.map((item) => (
        <SavingsDue key={item.ruleId} item={item} payday={payday} />
      ))}
      {plan.items.length === 0 ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Aún no hay vencimientos pendientes.
        </Text>
      ) : null}
      <CalendarLink />
      <PaidMaintenance rules={rules} />
    </View>
  )
}
