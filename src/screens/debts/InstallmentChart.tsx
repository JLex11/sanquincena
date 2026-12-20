import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Icon } from '../../assets/icons'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { Button } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { DebtScheduleRow } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import { installmentPage, installmentSplit } from './installmentChartModel'
import { RepaymentSplitBar } from './RepaymentSplitBar'

function month(row: DebtScheduleRow) {
  return formatSpanishDate(row.dateISO, 'short').slice(3)
}

function InstallmentColumn({
  row,
  peak,
  selected,
  showMonth,
  onPress,
}: {
  row: DebtScheduleRow
  peak: number
  selected: boolean
  showMonth: boolean
  onPress: () => void
}) {
  const { colors, spacing, radii, typography } = useTheme()
  const { capital, interest, unpaid } = installmentSplit(row)
  const height = spacing.xl * 3
  const paidHeight = Math.max(
    row.payment ? spacing.xs : 0,
    Math.round((height * row.payment) / peak),
  )
  const interestHeight =
    interest > 0
      ? Math.min(
          paidHeight - (capital ? 1 : 0),
          Math.max(1, Math.round((paidHeight * interest) / row.payment)),
        )
      : 0
  const label = [
    formatSpanishDate(row.dateISO),
    `Cuota de ${formatCOP(row.payment)}`,
    `Capital ${formatCOP(capital)}`,
    `Intereses ${formatCOP(interest)}`,
    unpaid > 0 && `Intereses sin cubrir ${formatCOP(unpaid)}`,
    `Saldo restante ${formatCOP(row.endingBalance)}`,
    selected && 'Seleccionada',
  ]
    .filter(Boolean)
    .join('. ')
  return (
    <ChartColumn
      label={label}
      id={`installment-${row.dateISO}`}
      onPress={onPress}
      height={height + spacing.sm + (showMonth ? typography.labelMd.lineHeight + spacing.xs : 0)}
      gap={spacing.xs}
    >
      <View
        layout={{ width: '72%', maxWidth: spacing.xl, height: paidHeight, overflow: 'hidden' }}
        style={{ cornerRadius: radii.sm, opacity: selected ? 1 : 0.52 }}
      >
        <View
          layout={{ height: interestHeight }}
          style={{ background: unpaid ? colors.error : colors.tertiary }}
        />
        <View
          layout={{ height: paidHeight - interestHeight }}
          style={{ background: colors.primary }}
        />
      </View>
      <View
        layout={{ height: spacing.xs, width: selected ? '72%' : spacing.xs, maxWidth: spacing.xl }}
        style={{
          cornerRadius: radii.full,
          background: selected ? colors.primary : unpaid ? colors.error : undefined,
        }}
      />
      {showMonth ? (
        <Text {...typography.labelMd} color={selected ? colors.primary : colors.onSurfaceVariant}>
          {month(row)}
        </Text>
      ) : null}
    </ChartColumn>
  )
}

export function InstallmentChart({
  rows,
  completed,
  partial,
  statement,
}: {
  rows: readonly DebtScheduleRow[]
  completed: number
  partial: boolean
  statement: boolean
}) {
  const { colors, typography, fonts, spacing, radii, fontScale } = useTheme()
  const [index, setIndex] = useState(0)
  const { visible, start, selected, peak, previous, next } = installmentPage(rows, index)
  const row = rows[selected]
  if (!row) return null
  const { capital, interest, unpaid } = installmentSplit(row)
  const title = selected
    ? `Cuota ${completed + row.monthIndex}`
    : partial
      ? 'Por completar'
      : statement
        ? 'Según tu extracto'
        : 'Próxima cuota'
  const pageButton = (back: boolean) => {
    const target = back ? previous : next
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={target === undefined}
        accessibilityLabel={back ? 'Cuotas anteriores' : 'Cuotas siguientes'}
        layout={{ width: 44, minHeight: 44, paddingHorizontal: 0 }}
        onPress={() => {
          if (target !== undefined) setIndex(target)
        }}
        leftIcon={
          <Icon
            name="arrow"
            layout={{ width: spacing.lg, height: spacing.lg }}
            style={{ rotate: back ? 180 : 0, tintColor: colors.primary }}
          />
        }
      />
    )
  }
  const metric = (label: string, amount: number, color?: string) => (
    <View layout={{ gap: spacing.xxs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        {color ? (
          <View
            layout={{ width: spacing.sm, height: spacing.sm }}
            style={{ background: color, cornerRadius: radii.full }}
          />
        ) : null}
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {label}
        </Text>
      </View>
      <Text {...typography.titleMd} font={fonts.tabularBold} color={colors.onSurface}>
        {formatCOP(amount)}
      </Text>
    </View>
  )
  const paged = previous !== undefined || next !== undefined
  const showMonths = visible.length * fontScale <= 8 && !paged
  const last = visible[visible.length - 1]
  return (
    <View layout={{ gap: spacing.sm }}>
      <View
        layout={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: spacing.xs,
        }}
      >
        <Text
          {...typography.titleMd}
          color={colors.onSurface}
        >{`${title} · ${formatSpanishDate(row.dateISO)}`}</Text>
        <Text {...typography.titleLg} font={fonts.tabularBold} color={colors.onSurface}>
          {formatCOP(row.payment)}
        </Text>
      </View>
      {visible.length > 1 ? (
        <ChartColumns count={visible.length} onSelect={(i) => setIndex(start + i)}>
          {visible.map((item, i) => (
            <InstallmentColumn
              key={item.dateISO}
              row={item}
              peak={peak}
              selected={item === row}
              showMonth={showMonths}
              onPress={() => setIndex(start + i)}
            />
          ))}
        </ChartColumns>
      ) : row.payment > 0 ? (
        <RepaymentSplitBar capitalShare={capital / row.payment} negative={unpaid > 0} />
      ) : null}
      {!showMonths ? (
        <View
          layout={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          {paged ? pageButton(true) : null}
          <Text
            {...typography.bodySm}
            color={colors.onSurfaceVariant}
          >{`${month(visible[0])} ${visible[0].dateISO.slice(0, 4)}`}</Text>
          {last !== visible[0] ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {`${month(last)} ${last.dateISO.slice(0, 4)}`}
            </Text>
          ) : null}
          {paged ? pageButton(false) : null}
        </View>
      ) : null}
      <View
        layout={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        {metric('Capital', capital, colors.primary)}
        {metric('Intereses', interest, unpaid ? colors.error : colors.tertiary)}
        {metric('Saldo restante', row.endingBalance)}
      </View>
      {unpaid > 0 ? (
        <Text
          {...typography.bodySm}
          color={colors.error}
        >{`Quedan ${formatCOP(unpaid)} de intereses sin cubrir.`}</Text>
      ) : null}
    </View>
  )
}
