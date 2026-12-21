import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { Button, EnteringView } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { Debt, DebtScheduleResult, DebtScheduleRow } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import {
  type AbonoSimulation,
  type AbonoSplit,
  abonoMilestones,
  abonoSimulation,
  abonoSliderMaximum,
} from './abonoSimulation'
import { AbonoSlider } from './abonoSlider'
import { installmentPage, installmentSplit } from './installmentChartModel'
import { RepaymentSplitBar } from './RepaymentSplitBar'

function month(row: DebtScheduleRow) {
  return formatSpanishDate(row.dateISO, 'short').slice(3)
}

function MetricBlock({
  label,
  value,
  color,
  tabular = true,
}: {
  label: string
  value: string
  color?: string
  /** Amounts keep the tabular mono; dates and prose values opt out. */
  tabular?: boolean
}) {
  const { colors, spacing, radii, typography, fonts } = useTheme()
  return (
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
      <Text
        {...typography.titleMd}
        color={colors.onSurface}
        {...(tabular ? { font: fonts.tabularBold } : {})}
      >
        {value}
      </Text>
    </View>
  )
}

/** Plan-level effect of the extra payment, next to the slider. */
function AbonoSummary({ simulation }: { simulation: AbonoSimulation }) {
  const { colors, spacing, typography } = useTheme()
  if (simulation.unsticks) {
    return (
      <Text {...typography.bodySm} color={colors.primary}>
        {`Hoy la deuda no baja con la cuota actual. Con este abono terminaría el ${
          simulation.newEndDateISO ? formatSpanishDate(simulation.newEndDateISO, 'monthYear') : ''
        }.`}
      </Text>
    )
  }
  return (
    <View
      layout={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        gap: spacing.sm,
      }}
    >
      <MetricBlock
        label="Cuotas que desaparecen"
        value={simulation.monthsSaved === null ? '—' : String(simulation.monthsSaved)}
      />
      <MetricBlock
        label="Nueva fecha de fin"
        tabular={false}
        value={
          simulation.simulatedMonths === 0
            ? 'Hoy'
            : simulation.newEndDateISO
              ? formatSpanishDate(simulation.newEndDateISO, 'monthYear')
              : 'No disponible'
        }
      />
      <MetricBlock
        label="Ahorro en intereses"
        value={
          simulation.interestSaved === null ? 'No disponible' : formatCOP(simulation.interestSaved)
        }
        color={
          simulation.interestSaved && simulation.interestSaved > 0 ? colors.primary : undefined
        }
      />
    </View>
  )
}

function InstallmentColumn({
  row,
  peak,
  selected,
  dimmed,
  showMonth,
  onPress,
  sim,
}: {
  row: DebtScheduleRow
  peak: number
  selected: boolean
  /** Selection language shared with Hoy/Metas: non-selected columns recede. */
  dimmed: boolean
  showMonth: boolean
  onPress: () => void
  /** undefined: normal chart. null: the installment disappears with the extra payment. */
  sim?: AbonoSplit | null
}) {
  const { colors, spacing, radii, typography } = useTheme()
  const { capital, interest, unpaid } = installmentSplit(row)
  const height = spacing.xl * 3
  const paidHeight = Math.max(
    row.payment ? spacing.xs : 0,
    Math.round((height * row.payment) / peak),
  )
  const interestHeight =
    row.payment > 0 && interest > 0
      ? Math.min(
          paidHeight - (capital ? 1 : 0),
          Math.max(1, Math.round((paidHeight * interest) / row.payment)),
        )
      : 0
  const simHeight = sim
    ? Math.min(
        paidHeight,
        Math.max(sim.payment ? spacing.xs : 0, Math.round((height * sim.payment) / peak)),
      )
    : 0
  const simInterestHeight =
    sim && sim.payment > 0 && sim.interest > 0
      ? Math.min(
          simHeight - (sim.capital ? 1 : 0),
          Math.max(1, Math.round((simHeight * sim.interest) / sim.payment)),
        )
      : 0
  const simLabel = sim
    ? [
        'Con abono:',
        `cuota de ${formatCOP(sim.payment)}`,
        `capital ${formatCOP(sim.capital)}`,
        `intereses ${formatCOP(sim.interest)}`,
        sim.unpaid > 0 && `intereses sin cubrir ${formatCOP(sim.unpaid)}`,
        `saldo restante ${formatCOP(sim.endingBalance)}`,
      ]
        .filter(Boolean)
        .join(' ')
    : sim === null
      ? 'Con el abono esta cuota desaparece'
      : undefined
  const label = [
    formatSpanishDate(row.dateISO),
    `Cuota de ${formatCOP(row.payment)}`,
    `Capital ${formatCOP(capital)}`,
    `Intereses ${formatCOP(interest)}`,
    unpaid > 0 && `Intereses sin cubrir ${formatCOP(unpaid)}`,
    `Saldo restante ${formatCOP(row.endingBalance)}`,
    simLabel,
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
        style={{ cornerRadius: radii.sm }}
      >
        <View
          layout={{ width: '100%', height: paidHeight, overflow: 'hidden' }}
          style={{ cornerRadius: radii.sm, opacity: sim !== undefined ? 0.3 : dimmed ? 0.38 : 1 }}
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
        {sim ? (
          <View
            layout={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: simHeight,
              overflow: 'hidden',
            }}
            style={{ cornerRadius: radii.sm }}
          >
            <View
              layout={{ height: simInterestHeight }}
              style={{ background: sim.unpaid ? colors.error : colors.tertiary }}
            />
            <View
              layout={{ height: simHeight - simInterestHeight }}
              style={{ background: colors.primary }}
            />
          </View>
        ) : null}
        {sim === null ? (
          <View
            layout={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              layout={{ width: '100%', height: spacing.xxs }}
              style={{ background: colors.onSurfaceVariant }}
            />
          </View>
        ) : null}
      </View>
      <View
        layout={{ height: spacing.xs, width: selected ? '72%' : spacing.xs, maxWidth: spacing.xl }}
        style={{
          cornerRadius: radii.full,
          background: unpaid ? colors.error : selected ? colors.primary : undefined,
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

export interface InstallmentChartAbono {
  debt: Debt
  /** Original full schedule: the baseline of the comparison. */
  baseline: DebtScheduleResult
  /** Opens the sheet where the extra payment is actually registered. */
  onRegister: () => void
}

/** Chart exploration state, elevated to the parent so it survives remounts. */
export interface InstallmentChartSelection {
  index: number
  simOpen: boolean
  extra: number
}

export function InstallmentChart({
  rows,
  completed,
  partial,
  statement,
  overdue = false,
  abono,
  selection,
  onSelectionChange,
}: {
  rows: readonly DebtScheduleRow[]
  completed: number
  partial: boolean
  statement: boolean
  /** The first installment fell due before today: the default view reads as overdue. */
  overdue?: boolean
  abono?: InstallmentChartAbono
  /** When provided, index/simOpen/extra live in the parent and survive remounts. */
  selection?: InstallmentChartSelection
  onSelectionChange?: (selection: InstallmentChartSelection) => void
}) {
  const { colors, typography, fonts, spacing, fontScale } = useTheme()
  const [internal, setInternal] = useState<InstallmentChartSelection>({
    index: 0,
    simOpen: false,
    extra: 0,
  })
  const current = selection ?? internal
  const update = (patch: Partial<InstallmentChartSelection>) => {
    if (selection) onSelectionChange?.({ ...selection, ...patch })
    else setInternal((prev) => ({ ...prev, ...patch }))
  }
  const index = current.index
  const simOpen = current.simOpen
  const extra = current.extra
  const simCap = abono ? abonoSliderMaximum(abono.debt) : 0
  const simulation = useMemo(
    () =>
      abono && simOpen && extra > 0 ? abonoSimulation(abono.debt, abono.baseline, extra) : null,
    [abono, simOpen, extra],
  )
  const milestones = useMemo(
    () => (abono && simOpen ? abonoMilestones(abono.debt, abono.baseline, simCap) : undefined),
    [abono, simOpen, simCap],
  )
  const { visible, start, selected, peak, previous, next } = installmentPage(rows, index)
  const row = rows[selected]
  if (!row) return null
  const { capital, interest, unpaid } = installmentSplit(row)
  const selectedSim = simulation ? (simulation.byDate.get(row.dateISO) ?? null) : undefined
  const title = selected
    ? `Cuota ${completed + row.monthIndex}`
    : partial
      ? 'Por completar'
      : statement
        ? 'Según tu extracto'
        : overdue
          ? 'Cuota vencida'
          : 'Próxima cuota'
  const titleColor =
    overdue && !selected && !partial && !statement ? colors.error : colors.onSurface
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
          if (target !== undefined) update({ index: target })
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
  const paged = previous !== undefined || next !== undefined
  const showMonths = visible.length * fontScale <= 8 && !paged
  const last = visible[visible.length - 1]
  const shownUnpaid = selectedSim ? selectedSim.unpaid : unpaid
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
          color={titleColor}
        >{`${title} · ${formatSpanishDate(row.dateISO)}`}</Text>
        <Text {...typography.titleLg} font={fonts.tabularBold} color={titleColor}>
          {formatCOP(row.payment)}
        </Text>
      </View>
      {visible.length > 1 ? (
        <ChartColumns count={visible.length} onSelect={(i) => update({ index: start + i })}>
          {visible.map((item, i) => (
            <InstallmentColumn
              key={item.dateISO}
              row={item}
              peak={peak}
              selected={item === row}
              dimmed={!!selected && item !== row}
              showMonth={showMonths}
              onPress={() => update({ index: start + i })}
              sim={simulation ? (simulation.byDate.get(item.dateISO) ?? null) : undefined}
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
            {...typography.labelMd}
            color={colors.onSurfaceVariant}
          >{`${month(visible[0])} ${visible[0].dateISO.slice(0, 4)}`}</Text>
          {last !== visible[0] ? (
            <Text {...typography.labelMd} color={colors.onSurfaceVariant}>
              {`${month(last)} ${last.dateISO.slice(0, 4)}`}
            </Text>
          ) : null}
          {paged ? pageButton(false) : null}
        </View>
      ) : null}
      {selectedSim === null ? (
        <Text {...typography.bodySm} color={colors.primary}>
          {`Con un abono de ${formatCOP(extra)}, la cuota del ${formatSpanishDate(row.dateISO)} desaparecería.`}
        </Text>
      ) : (
        <>
          {simulation ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Después del abono:
            </Text>
          ) : null}
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <MetricBlock
              label="Capital"
              value={formatCOP(selectedSim ? selectedSim.capital : capital)}
              color={colors.primary}
            />
            <MetricBlock
              label="Intereses"
              value={formatCOP(selectedSim ? selectedSim.interest : interest)}
              color={shownUnpaid ? colors.error : colors.tertiary}
            />
            <MetricBlock
              label="Saldo restante"
              value={formatCOP(selectedSim ? selectedSim.endingBalance : row.endingBalance)}
            />
          </View>
          {shownUnpaid > 0 ? (
            <Text
              {...typography.bodySm}
              color={colors.error}
            >{`Quedan ${formatCOP(shownUnpaid)} de intereses sin cubrir.`}</Text>
          ) : null}
        </>
      )}
      {abono ? (
        <>
          <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
          <View layout={{ flexDirection: 'row' }}>
            <Button
              variant="ghost"
              size="sm"
              title={simOpen ? 'Cerrar simulación' : 'Simular abono'}
              accessibilityLabel={
                simOpen ? 'Cerrar simulación de abono extra' : 'Abrir simulación de abono extra'
              }
              layout={{ minHeight: 44, paddingHorizontal: 0 }}
              onPress={() => update({ simOpen: !simOpen })}
              leftIcon={
                <Icon
                  name="compare"
                  layout={{ width: 16, height: 16 }}
                  style={{ tintColor: colors.primary }}
                />
              }
            />
          </View>
          {simOpen ? (
            <EnteringView key="abono-panel" layout={{ gap: spacing.sm }}>
              {simulation ? (
                <AbonoSummary simulation={simulation} />
              ) : (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  Arrastra el deslizador para ver qué cuotas desaparecerían con un abono extra.
                </Text>
              )}
              <AbonoSlider
                label="Abono extra"
                value={extra}
                maximum={simCap}
                milestones={milestones}
                onChange={(value) => update({ extra: value })}
                hintEnd={`Liquidar todo · ${formatCOP(simCap)}`}
              />
              <View layout={{ flexDirection: 'row' }}>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Registrar abono extra"
                  layout={{ minHeight: 44, paddingHorizontal: 0 }}
                  onPress={abono.onRegister}
                />
              </View>
            </EnteringView>
          ) : null}
        </>
      ) : null}
    </View>
  )
}
