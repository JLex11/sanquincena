import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { SelectField, SheetFormLayout } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { VehicleSavingsItem, VehicleYearHit, VehicleYearMonth } from '../../domain/vehicles'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useVehicleSummary } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MotoDivider, MotoListRow, MotoSectionTitle } from './MotoListRow'
import { MotoAmount } from './MotoSavingsCards'
import { VEHICLE_KIND_ICONS } from './motoIcons'

const BAR_HEIGHT = 128

function monthName(month: VehicleYearMonth) {
  return formatSpanishDate(`${month.monthISO}-01`, 'monthYear')
}

function MonthBar({
  month,
  maximum,
  selected,
  onPress,
}: {
  month: VehicleYearMonth
  maximum: number
  selected: boolean
  onPress: () => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(
    viewRef,
    `${monthName(month)}, ${formatCOP(month.total)}${selected ? ', seleccionado' : ''}`,
    'button',
    true,
    false,
    onPress,
  )
  const height = month.total > 0 ? Math.max(6, Math.round((BAR_HEIGHT * month.total) / maximum)) : 3
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ flex: 1, alignItems: 'center', gap: spacing.sm }}
    >
      <View
        layout={{
          height: BAR_HEIGHT,
          width: '100%',
          paddingHorizontal: spacing.xxs,
          justifyContent: 'flex-end',
        }}
      >
        <View
          layout={{ height }}
          style={{
            cornerRadius: radii.sm,
            background: selected || month.total ? colors.primary : colors.surfaceContainerHigh,
            opacity: !selected && month.total > 0 ? 0.45 : 1,
          }}
        />
      </View>
      <Text
        {...typography.labelSm}
        fontWeight={selected ? 'bold' : 'medium'}
        color={selected ? colors.primary : colors.onSurfaceVariant}
      >
        {month.label}
      </Text>
    </View>
  )
}

function PaymentRow({ hit, due }: { hit: VehicleYearHit; due?: VehicleSavingsItem }) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoCalendarioSheet'>>()
  const title = `${due?.title ?? hit.label} · ${formatSpanishDate(hit.dateISO, 'short').toLowerCase()}`
  const detail = !due
    ? 'Ahorro disponible al cerrar el vencimiento anterior'
    : due.remaining === 0
      ? 'Dinero listo'
      : due.goalId
        ? `${formatCOP(due.saved)} ahorrados`
        : 'Sin meta de ahorro'
  return (
    <MotoListRow
      icon={VEHICLE_KIND_ICONS[hit.expenseKind]}
      title={title}
      detail={detail}
      amount={hit.amount}
      onPress={
        due ? () => navigation.replace('MotoDetalleSheet', { ruleId: due.ruleId }) : undefined
      }
    />
  )
}

export function MotoCalendarioSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoCalendarioSheet'>>()
  const { colors, fonts, spacing, typography } = useTheme()
  const summary = useVehicleSummary()
  const [selectedMonth, setSelectedMonth] = useState<string>()
  const months = summary?.yearStrip ?? []
  const selected =
    months.find((month) => month.monthISO === selectedMonth) ??
    months.find((month) => month.total > 0)
  const maximum = Math.max(1, ...months.map((month) => month.total))
  const total = months.reduce((sum, month) => sum + month.total, 0)
  const rows =
    selected?.hits.map((hit) => ({
      hit,
      due: summary?.savingsPlan.items.find(
        (item) => item.ruleId === hit.ruleId && item.occurrenceDateISO === hit.occurrenceDateISO,
      ),
    })) ?? []
  const remaining = rows.reduce((sum, { hit, due }) => sum + (due?.remaining ?? hit.amount), 0)

  return (
    <SheetFormLayout
      fitToContent={false}
      title="Calendario de pagos"
      onClose={() => navigation.goBack()}
    >
      {selected && total > 0 ? (
        <>
          <SelectField
            label={`${monthName(months[0]!)} – ${monthName(months[months.length - 1]!).toLowerCase()}`}
            accessibilityLabel="Consultar mes"
            options={months.map((month) => ({
              label: monthName(month),
              value: month.monthISO,
              detail: formatCOP(month.total),
            }))}
            value={selected.monthISO}
            onChange={setSelectedMonth}
          />
          <View layout={{ flexDirection: 'row' }}>
            {months.map((month) => (
              <MonthBar
                key={month.monthISO}
                month={month}
                maximum={maximum}
                selected={month.monthISO === selected.monthISO}
                onPress={() => setSelectedMonth(month.monthISO)}
              />
            ))}
          </View>
          <MotoDivider />
          <MotoSectionTitle
            title={monthName(selected)}
            label={`${rows.length} ${rows.length === 1 ? 'pago' : 'pagos'}`}
          />
          {rows.length > 0 ? (
            <>
              <Text
                {...typography.displayLgMobile}
                font={fonts.tabularBold}
                color={colors.onSurface}
              >
                {formatCOP(selected.total)}
              </Text>
              {rows.map(({ hit, due }, index) => (
                <View key={`${hit.ruleId}:${hit.occurrenceDateISO}`} layout={{ gap: spacing.md }}>
                  <PaymentRow hit={hit} due={due} />
                  {index < rows.length - 1 ? <MotoDivider /> : null}
                </View>
              ))}
              <MotoAmount label="Falta por ahorrar" amount={remaining} strong />
            </>
          ) : (
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
              Sin pagos este mes.
            </Text>
          )}
          <Text
            {...typography.bodySm}
            color={colors.onSurfaceVariant}
          >{`${formatCOP(total)} en los próximos 12 meses`}</Text>
        </>
      ) : (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Sin pagos programados en los próximos 12 meses.
        </Text>
      )}
    </SheetFormLayout>
  )
}
