import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { EnteringView } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { VEHICLE_CATEGORY, VEHICLE_EXPENSE_KIND_LABELS } from '../../domain/vehiclePresets'
import type { VehicleSummary } from '../../domain/vehicles'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useLedger, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MotoDivider, MotoListRow, MotoSectionTitle } from './MotoListRow'
import { MotoAmount } from './MotoSavingsCards'
import { VEHICLE_KIND_ICONS } from './motoIcons'

function MotoSpending({ summary }: { summary: VehicleSummary }) {
  const todayISO = useTodayISO()
  const ledger = useLedger()
  const { colors, spacing, typography, fonts, radii } = useTheme()
  const spending = useMemo(() => {
    const start = `${todayISO.slice(0, 7)}-01`
    const totals = new Map<string, number>()
    for (const entry of ledger) {
      if (
        entry.vehicleId !== summary.vehicle.id ||
        entry.effectiveDateISO < start ||
        entry.effectiveDateISO > todayISO ||
        !entry.amount
      )
        continue
      const label = entry.vehicleExpenseKind
        ? VEHICLE_EXPENSE_KIND_LABELS[entry.vehicleExpenseKind]
        : entry.category || VEHICLE_CATEGORY
      totals.set(label, (totals.get(label) ?? 0) - entry.amount)
    }
    return [...totals].filter(([, net]) => net !== 0).sort((a, b) => b[1] - a[1])
  }, [ledger, summary.vehicle.id, todayISO])
  const palette = [colors.primary, colors.secondaryContainer, colors.accent, colors.secondary]
  const amount = formatCOP(summary.spentThisMonth)
  return (
    <>
      <MotoSectionTitle title="Gasto real" label={formatSpanishDate(todayISO, 'monthYear')} />
      <Text
        {...(amount.length > 12 ? typography.headlineLg : typography.displayLg)}
        font={fonts.tabularBold}
        color={colors.onSurface}
      >
        {amount}
      </Text>
      {spending.length === 0 ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Sin gastos registrados este mes.
        </Text>
      ) : null}
      {summary.spentThisMonth > 0 ? (
        <View
          layout={{ flexDirection: 'row', height: spacing.sm, overflow: 'hidden' }}
          style={{ cornerRadius: radii.full }}
        >
          {spending.map(([label, net], index) =>
            net > 0 ? (
              <View
                key={label}
                layout={{ flex: net }}
                style={{ background: palette[index % palette.length] }}
              />
            ) : null,
          )}
        </View>
      ) : null}
      {spending.map(([label, net]) => (
        <MotoAmount key={label} label={label} amount={net} />
      ))}
      <MotoDivider />
      <MotoAmount strong label="Últimos 12 meses" amount={summary.spentLast12Months} />
      <MotoDivider />
    </>
  )
}

export function MotoGastos({
  summary,
  expanded,
  onToggle,
}: {
  summary: VehicleSummary
  expanded: boolean
  onToggle: () => void
}) {
  const plan = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, spacing, typography } = useTheme()
  const { budgetItems, monthlyBudget } = summary.savingsPlan
  const edit = (ruleId: string) => root.navigate('MovimientoFormSheet', { ruleId })
  return (
    <View layout={{ gap: spacing.md }}>
      <MotoSpending summary={summary} />
      <MotoSectionTitle
        title="Presupuesto mensual"
        label="+ Añadir gasto"
        onPress={() => plan.navigate('MotoGastoSheet', {})}
      />
      {budgetItems.length === 0 ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Puedes añadir estimados de gasolina, parqueadero o mantenimiento.
        </Text>
      ) : null}
      {budgetItems.map((item) => {
        const kind = summary.rules.find((rule) => rule.id === item.ruleId)?.vehicleExpenseKind
        return (
          <MotoListRow
            key={item.ruleId}
            icon={VEHICLE_KIND_ICONS[kind ?? 'otro']}
            title={item.title}
            detail="Estimado mensual"
            amount={item.amount}
            onPress={() => edit(item.ruleId)}
          />
        )
      })}
      <MotoAmount strong label="Total habitual" amount={monthlyBudget} />
      <MotoDivider />
      <MotoAmount strong label="Costo mensual promedio" amount={summary.monthlyProvision} />
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
        Incluye los gastos habituales y los pagos recurrentes repartidos por mes. Excluye los pagos
        únicos.
      </Text>
      {summary.rules.length > 0 ? (
        <MotoListRow
          icon="edit"
          title="Administrar gastos"
          detail="Editar montos, fechas y anticipación"
          action={expanded ? 'Ocultar' : 'Editar'}
          expanded={expanded}
          onPress={onToggle}
        />
      ) : null}
      {expanded ? (
        <EnteringView layout={{ gap: spacing.md }}>
          {summary.rules.map((rule) => (
            <MotoListRow
              key={rule.id}
              icon={VEHICLE_KIND_ICONS[rule.vehicleExpenseKind ?? 'otro']}
              title={rule.title}
              detail={describeRuleSchedule(rule)}
              amount={rule.amount}
              onPress={() => edit(rule.id)}
            />
          ))}
        </EnteringView>
      ) : null}
    </View>
  )
}
