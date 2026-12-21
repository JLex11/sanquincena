import { Text, View } from 'nitro-ui-renderer'
import { memo } from 'react'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import type { HistoryDay, HistoryDayChart } from './historyChartModel'

type SelectDay = (dateISO: string | undefined) => void

const HistoryDayColumn = memo(function HistoryDayColumn({
  day,
  peak,
  selected,
  dimmed,
  onSelect,
}: {
  day: HistoryDay
  peak: number
  selected: boolean
  dimmed: boolean
  onSelect: SelectDay
}) {
  const { colors, spacing, radii } = useTheme()
  const toggle = () => onSelect(selected ? undefined : day.dateISO)
  const total = day.income + day.expense
  const area = spacing.xl * 2
  const bar = total && peak ? Math.max(spacing.xs, Math.round((total / peak) * area)) : 0
  const incomeHeight = total && day.income ? Math.round((day.income / total) * bar) : 0
  const expenseHeight = Math.max(0, bar - incomeHeight)
  const label = [
    formatSpanishDate(day.dateISO),
    day.income ? `Ingresos por ${formatCOP(day.income)}` : undefined,
    day.expense ? `Gastos por ${formatCOP(day.expense)}` : undefined,
    !total && 'Sin movimientos',
    selected && 'Seleccionado. Ver todo el período',
  ]
    .filter(Boolean)
    .join('. ')
  const opacity = !total ? 0.19 : dimmed ? 0.38 : 1
  return (
    <ChartColumn
      label={label}
      id={`historial-day-${day.dateISO}`}
      onPress={toggle}
      height={area + spacing.xs}
      gap={spacing.xs}
    >
      <View
        layout={{
          width: '72%',
          maxWidth: spacing.xl,
          height: total ? bar : spacing.xs,
          overflow: 'hidden',
        }}
        style={{ cornerRadius: total ? radii.sm : radii.full, opacity }}
      >
        {total ? (
          <>
            <View
              layout={{ height: incomeHeight, width: '100%' }}
              style={{ background: colors.primary }}
            />
            <View
              layout={{ height: expenseHeight, width: '100%' }}
              style={{ background: colors.onSurfaceVariant }}
            />
          </>
        ) : (
          <View layout={{ height: spacing.xs }} style={{ background: colors.onSurfaceVariant }} />
        )}
      </View>
      <View
        layout={{ height: spacing.xs, width: selected ? '72%' : spacing.xs, maxWidth: spacing.xl }}
        style={{ background: selected ? colors.onSurface : undefined, cornerRadius: radii.full }}
      />
    </ChartColumn>
  )
})

export function HistoryChart({
  model,
  selected,
  onSelect,
  todayISO,
}: {
  model: HistoryDayChart
  selected?: string
  onSelect: SelectDay
  todayISO: string
}) {
  const { colors, spacing, typography, fontScale, radii } = useTheme()
  const { days, peak } = model
  const first = days[0]!
  const last = days[days.length - 1]!
  const end =
    last.dateISO === todayISO
      ? fontScale > 1.1
        ? 'Hoy'
        : `Hoy · ${formatSpanishDate(last.dateISO, 'short')}`
      : formatSpanishDate(last.dateISO, 'short')
  return (
    <View layout={{ gap: spacing.xs, paddingTop: spacing.sm }}>
      <ChartColumns count={days.length} onSelect={(index) => onSelect(days[index]!.dateISO)}>
        {days.map((day) => (
          <HistoryDayColumn
            key={day.dateISO}
            day={day}
            peak={peak}
            selected={selected === day.dateISO}
            dimmed={!!selected && selected !== day.dateISO}
            onSelect={onSelect}
          />
        ))}
      </ChartColumns>
      <View
        layout={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
          {formatSpanishDate(first.dateISO, 'short')}
        </Text>
        <View layout={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
          <View layout={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
            <View
              layout={{ width: spacing.sm, height: spacing.sm }}
              style={{ background: colors.primary, cornerRadius: radii.full }}
            />
            <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
              Ingresos
            </Text>
          </View>
          <View layout={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
            <View
              layout={{ width: spacing.sm, height: spacing.sm }}
              style={{ background: colors.onSurfaceVariant, cornerRadius: radii.full }}
            />
            <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
              Gastos
            </Text>
          </View>
        </View>
        <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
          {end}
        </Text>
      </View>
    </View>
  )
}
