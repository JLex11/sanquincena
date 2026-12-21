import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { ShareBar } from '../../components/ShareBar'
import { Button, EnteringView, SegmentedControl } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import type { LedgerEntry, VehicleExpenseKind } from '../../domain/types'
import type { VehicleSummary } from '../../domain/vehicles'
import { hapticSelection } from '../../native/haptics'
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
import { motoBudgetComparison, motoSpending } from './motoSpending'

const periods = [
  { value: 'month', label: 'Este mes' },
  { value: 'year', label: '12 meses' },
] as const

function paymentDate(entry: LedgerEntry, period: 'month' | 'year') {
  const date = formatSpanishDate(entry.effectiveDateISO, period === 'month' ? 'short' : 'medium')
  return `${date}${entry.estimatedDate ? ' · Fecha estimada' : ''}${entry.amount > 0 ? ' · Abono' : ''}`
}

function MotoSpending({ summary }: { summary: VehicleSummary }) {
  const plan = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const todayISO = useTodayISO()
  const ledger = useLedger()
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const [period, setPeriod] = useState<'month' | 'year'>('month')
  const [label, setLabel] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const [shown, setShown] = useState(3)
  const { rows, credits, positiveTotal } = useMemo(
    () => motoSpending(ledger, summary.vehicle.id, todayISO, period),
    [ledger, summary.vehicle.id, todayISO, period],
  )
  const selected = rows.find((row) => row.label === label)
  const comparison = useMemo(
    () =>
      period === 'month'
        ? motoBudgetComparison(rows, summary.savingsPlan.budgetItems, summary.rules)
        : undefined,
    [rows, period, summary],
  )
  const select = (next?: string, open = true) => {
    if (next === selected?.label && expanded === open) return
    hapticSelection()
    setLabel(next)
    setExpanded(!!next && open)
    setShown(3)
  }
  const total = period === 'month' ? summary.spentThisMonth : summary.spentLast12Months
  const amount = formatCOP(Math.abs(selected?.net ?? total))
  // Series tokens only: no text or line fills, and warning/error stay reserved
  // for urgency. The token set offers three data hues plus the spend neutral, so
  // the two insurances share tertiary and impuesto/tecno reuse secondary/accent
  // (rarely neighbours); titles and row icons disambiguate, like uncategorized
  // rows already do with the neutral.
  const palette = {
    gasolina: colors.primary,
    mantenimiento: colors.accent,
    parqueadero: colors.secondary,
    soat: colors.tertiary,
    seguro: colors.tertiary,
    impuesto: colors.secondary,
    tecno: colors.accent,
    otro: colors.onSurfaceVariant,
  }
  const colorFor = (kind?: VehicleExpenseKind) => palette[kind ?? 'otro']
  const segments = rows
    .filter((row) => row.net > 0)
    .map((row) => ({
      id: row.label,
      balance: row.net,
      color: colorFor(row.kind),
      label: `${row.label}. ${formatCOP(row.net)}. ${row.share}.`,
    }))
  const subtitle = selected
    ? selected.share
      ? `${selected.label} · ${selected.share} ${credits ? 'del reparto' : 'del gasto'}`
      : `${selected.label} · A favor ${formatCOP(Math.abs(selected.net))}`
    : period === 'month'
      ? formatSpanishDate(todayISO, 'monthYear')
      : 'Últimos 12 meses'
  const count = rows.reduce((sum, row) => sum + row.entries.length, 0)
  return (
    <>
      <View layout={{ gap: spacing.xs }}>
        <View
          layout={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.sm,
          }}
        >
          <Text {...typography.headlineMd} color={colors.onSurface}>
            Gasto real
          </Text>
          <SegmentedControl
            options={periods}
            value={period}
            variant="inset"
            onChange={(next) => {
              if (next === period) return
              setPeriod(next)
              setLabel(undefined)
              setExpanded(false)
              setShown(3)
            }}
          />
        </View>
        <View layout={{ alignItems: 'center', paddingTop: spacing.sm }}>
          <Text
            {...(amount.length * fontScale > 16
              ? typography.headlineMd
              : amount.length * fontScale > 12
                ? typography.headlineLg
                : typography.displayLg)}
            font={fonts.tabularBold}
            color={colors.onSurface}
            textAlign="center"
            layout={{ minHeight: typography.displayLg.lineHeight }}
          >
            {amount}
          </Text>
          {selected ? (
            <Button
              accessibilityLabel={`${subtitle}. Ver total`}
              variant="ghost"
              size="sm"
              leftIcon={
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                    flexShrink: 1,
                  }}
                >
                  <View
                    layout={{ width: spacing.sm, height: spacing.sm }}
                    style={{ background: colorFor(selected.kind), cornerRadius: spacing.sm }}
                  />
                  <Text {...typography.bodyMd} layout={{ flexShrink: 1 }} color={colors.onSurface}>
                    {subtitle}
                  </Text>
                  <Icon
                    name="close"
                    layout={{ width: 14, height: 14 }}
                    style={{ tintColor: colors.primary }}
                  />
                </View>
              }
              layout={{ paddingHorizontal: 0, paddingVertical: 0 }}
              onPress={() => select()}
            />
          ) : (
            <View layout={{ minHeight: 44, justifyContent: 'center' }}>
              <Text {...typography.bodyMd} textAlign="center" color={colors.onSurfaceVariant}>
                {count
                  ? `${subtitle} · ${count === 1 ? '1 movimiento' : `${count} movimientos`}`
                  : subtitle}
              </Text>
            </View>
          )}
        </View>
        {segments.length ? (
          <ShareBar
            idPrefix="moto-share"
            segments={segments}
            selectedId={selected?.share ? selected.label : undefined}
            onSelect={(next) => select(next)}
            onScrub={(next) => select(next, false)}
          />
        ) : null}
        {credits > 0 && positiveTotal > 0 ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {`La barra reparte ${formatCOP(positiveTotal)} antes de descontar ${formatCOP(credits)} a favor en otras categorías.`}
          </Text>
        ) : null}
        {!rows.length ? (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {period === 'month'
              ? 'Sin gastos netos este mes.'
              : 'Sin gastos netos en los últimos 12 meses.'}
          </Text>
        ) : null}
      </View>
      {rows.length ? (
        <View>
          {rows.map((row) => {
            const { label, net, kind, entries, share, singleCategory } = row
            const active = selected === row && expanded
            const monthly = comparison?.get(label)
            const only = entries.length === 1 ? entries[0] : undefined
            const detail =
              monthly?.spent === net
                ? monthly.budget === net
                  ? 'Según lo previsto'
                  : `Previsto ${formatCOP(monthly.budget)}`
                : only
                  ? '1 movimiento'
                  : `${entries.length} movimientos`
            return (
              <View key={label}>
                <MotoListRow
                  icon={kind ? VEHICLE_KIND_ICONS[kind] : 'receipt'}
                  iconColor={net > 0 ? colorFor(kind) : colors.onSurfaceVariant}
                  highlighted={selected === row}
                  title={label}
                  detail={`${share ?? 'A favor'} · ${detail}`}
                  amount={Math.abs(net)}
                  expanded={active}
                  onPress={() => select(active ? undefined : label)}
                />
                {active ? (
                  <View
                    layout={{
                      paddingLeft: 22 + spacing.md,
                      gap: spacing.sm,
                      paddingBottom: spacing.sm,
                    }}
                  >
                    {only
                      ? null
                      : entries.slice(0, shown).map((entry) => (
                          <View
                            key={entry.id}
                            layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                          >
                            <View layout={{ flex: 1 }}>
                              <Text {...typography.bodyMd} color={colors.onSurface}>
                                {entry.title}
                              </Text>
                              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                                {paymentDate(entry, period)}
                              </Text>
                            </View>
                            <Text
                              {...typography.bodyMd}
                              font={fonts.tabularRegular}
                              color={colors.onSurface}
                              layout={{ maxWidth: '50%' }}
                            >
                              {formatCOP(-entry.amount)}
                            </Text>
                          </View>
                        ))}
                    <View
                      layout={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: spacing.sm,
                      }}
                    >
                      {only ? (
                        <Text
                          {...typography.bodyMd}
                          color={colors.onSurfaceVariant}
                          layout={{ flex: 1 }}
                        >
                          {only.title !== label ? `${only.title} · ` : ''}
                          {paymentDate(only, period)}
                        </Text>
                      ) : null}
                      {monthly && monthly.spent !== net ? (
                        <Text
                          {...typography.bodySm}
                          color={
                            monthly.spent > monthly.budget
                              ? colors.onWarningContainer
                              : colors.onSurfaceVariant
                          }
                        >
                          {`Habitual ${formatCOP(monthly.spent)} de ${formatCOP(monthly.budget)}`}
                        </Text>
                      ) : null}
                      {entries.length > shown ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Ver más"
                          onPress={() => setShown(shown + 10)}
                        />
                      ) : null}
                      {period === 'month' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          layout={{ paddingHorizontal: 0 }}
                          title={
                            singleCategory ? `Historial de ${singleCategory}` : 'Historial del mes'
                          }
                          onPress={() =>
                            plan.navigate('LineaTemporalHome', {
                              linkId: `moto-${label}-${todayISO}`,
                              initialFilter: 'expense',
                              initialRecordStatus: 'paid',
                              initialMonthKey: todayISO.slice(0, 7),
                              ...(singleCategory ? { initialCategory: singleCategory } : {}),
                            })
                          }
                        />
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            )
          })}
        </View>
      ) : null}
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
      {budgetItems.length ? <MotoAmount label="Gastos habituales" amount={monthlyBudget} /> : null}
      {summary.monthlyProvision !== monthlyBudget && (
        <>
          <MotoAmount strong label="Costo mensual promedio" amount={summary.monthlyProvision} />
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            Incluye los gastos habituales y los pagos recurrentes repartidos por mes. Excluye los
            pagos únicos.
          </Text>
        </>
      )}
      {summary.rules.length > 0 ? (
        <MotoListRow
          icon="edit"
          title="Administrar gastos"
          detail={`${summary.rules.length === 1 ? '1 gasto' : `${summary.rules.length} gastos`} · Montos y fechas`}
          action={expanded ? 'Ocultar' : 'Editar'}
          expanded={expanded}
          onPress={onToggle}
        />
      ) : null}
      {expanded ? (
        <EnteringView layout={{ gap: spacing.md }}>
          {summary.rules.map((rule) => {
            const budget = budgetItems.find((item) => item.ruleId === rule.id)
            return (
              <MotoListRow
                key={rule.id}
                icon={VEHICLE_KIND_ICONS[rule.vehicleExpenseKind ?? 'otro']}
                title={rule.title}
                detail={
                  budget && budget.amount !== rule.amount
                    ? `Estimado mensual · ${formatCOP(budget.amount)}`
                    : describeRuleSchedule(rule)
                }
                amount={rule.amount}
                onPress={() => edit(rule.id)}
              />
            )
          })}
        </EnteringView>
      ) : null}
    </View>
  )
}
