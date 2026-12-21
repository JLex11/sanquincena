import { Text, View } from 'nitro-ui-renderer'
import { memo, type ReactNode } from 'react'
import { Icon } from '../../assets/icons'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import type { PaymentDay, paymentHistogram } from './paymentHistogramModel'

type Histogram = NonNullable<ReturnType<typeof paymentHistogram>>
type SelectDate = (dateISO: string | undefined) => void

const DayColumn = memo(function DayColumn({
  day,
  peak,
  selected,
  dimmed,
  onSelect,
}: {
  day: PaymentDay
  peak: number
  selected: boolean
  dimmed: boolean
  onSelect: SelectDate
}) {
  const { colors, spacing, radii } = useTheme()
  const toggle = () => onSelect(selected ? undefined : day.dateISO)
  const label = [
    formatSpanishDate(day.dateISO),
    day.payday && 'Día de pago',
    day.amount ? `Pagos pendientes por ${formatCOP(day.amount)}` : 'Sin pagos pendientes',
    day.breach && 'Saldo por debajo del mínimo',
    day.pocketShortfall && 'Saldo insuficiente en el bolsillo',
    selected && 'Seleccionado. Ver todos',
  ]
    .filter(Boolean)
    .join('. ')
  const height = spacing.xl * 2
  const risk = day.breach || day.pocketShortfall
  const tint = risk ? colors.error : colors.onSurfaceVariant
  return (
    <ChartColumn
      label={label}
      id={`payment-day-${day.dateISO}`}
      onPress={toggle}
      height={height + spacing.sm}
      gap={spacing.xs}
    >
      <View
        layout={{
          width: '72%',
          maxWidth: spacing.xl,
          height: day.amount
            ? Math.max(spacing.sm, Math.round((day.amount / peak) * height))
            : spacing.xs,
        }}
        style={{
          background: tint,
          cornerRadius: radii.sm,
          opacity: !day.amount && !selected ? 0.19 : dimmed ? 0.38 : 1,
        }}
      />
      <View
        layout={{ height: spacing.xs, width: selected ? '72%' : spacing.xs, maxWidth: spacing.xl }}
        style={{
          background: selected ? colors.onSurface : risk ? tint : undefined,
          cornerRadius: radii.full,
        }}
      />
    </ChartColumn>
  )
})

export function PaymentWarning({ day, onSelect }: { day: PaymentDay; onSelect?: SelectDate }) {
  const { colors, spacing, typography } = useTheme()
  const open = () => onSelect?.(day.dateISO)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: open, enabled: !!onSelect })
  const date = formatSpanishDate(day.dateISO, 'short')
  const detail = day.breach
    ? `Faltarían ${formatCOP(day.breach.deficit)} para alcanzar tu saldo mínimo.`
    : 'Saldo insuficiente en un bolsillo'
  const label = onSelect ? `${date} · ${detail}` : detail
  useAccessibility(
    viewRef,
    onSelect ? `${label}. Ver pagos del día` : label,
    onSelect ? 'button' : 'text',
    !!onSelect,
    false,
    open,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled={!!onSelect}
      layout={{
        flexDirection: 'row',
        gap: spacing.xs,
        alignItems: 'center',
        minHeight: onSelect ? 44 : undefined,
      }}
    >
      <Icon
        name="alert"
        layout={{ width: spacing.lg, height: spacing.lg }}
        style={{ tintColor: colors.error }}
      />
      <Text {...typography.bodySm} color={colors.error} layout={{ flex: 1 }}>
        {label}
      </Text>
      {onSelect ? (
        <Icon
          name="arrow"
          layout={{ width: spacing.lg, height: spacing.lg }}
          style={{ tintColor: colors.error }}
        />
      ) : null}
    </View>
  )
}

export type PaymentChart = {
  model: Histogram
  selected?: PaymentDay
  onSelect: SelectDate
}

export function PaymentHistogram({
  model,
  selected,
  onSelect,
  payday,
}: PaymentChart & { payday?: ReactNode }) {
  const { colors, spacing, typography, fonts, fontScale } = useTheme()
  const { days, peak, total } = model
  const last = days[days.length - 1]
  const caption = selected
    ? selected.dateISO === days[0].dateISO
      ? 'Pagos de hoy'
      : `Pagos del ${formatSpanishDate(selected.dateISO, 'short')}`
    : 'Próximos pagos'
  return (
    <View layout={{ gap: spacing.xs, paddingTop: spacing.sm }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: spacing.xs,
        }}
      >
        <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
          {caption}
        </Text>
        <Text {...typography.titleLg} color={colors.onSurface} font={fonts.tabularBold}>
          {formatCOP(selected?.amount ?? total)}
        </Text>
      </View>
      <ChartColumns count={days.length} onSelect={(i) => onSelect(days[i].dateISO)}>
        {days.map((day) => (
          <DayColumn
            key={day.dateISO}
            day={day}
            peak={peak}
            selected={selected === day}
            dimmed={!!selected && day !== selected}
            onSelect={onSelect}
          />
        ))}
      </ChartColumns>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
          {fontScale > 1.1 ? 'Hoy' : `Hoy · ${formatSpanishDate(days[0].dateISO, 'short')}`}
        </Text>
        {payday ?? (
          <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
            {formatSpanishDate(last.dateISO, 'short')}
          </Text>
        )}
      </View>
    </View>
  )
}
