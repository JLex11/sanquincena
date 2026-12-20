import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { AmountSlider, Button } from '../../components/ui'
import { daysBetweenISO, formatCOP, formatSpanishDate } from '../../domain/format'
import type { GoalProgress } from '../../domain/goals'
import { payCycleCopy, type ResolvedPayCycle } from '../../domain/payCycle'
import { useTheme } from '../../theme/tokens'
import { goalTimeline, projectGoal } from './goalProjection'

const dashes = Array.from({ length: 10 }, (_, index) => `dash-${index}`)

export function GoalProjectionHero({
  items,
  cycle,
  today,
  onContribute,
}: {
  items: GoalProgress[]
  cycle: ResolvedPayCycle
  today: string
  onContribute: (item: GoalProgress, amount: number) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const [id, setId] = useState<string>()
  const [amounts, setAmounts] = useState<Record<string, number | undefined>>({})
  const index = Math.max(
    0,
    items.findIndex((item) => item.goal.id === id),
  )
  const item = items[index]!
  const key = `${item.goal.id}:${item.remaining}:${item.goal.targetDateISO}:${today}`
  const arrow = (step: number) =>
    items.length > 1 ? (
      <Button
        variant="ghost"
        size="sm"
        accessibilityLabel={step < 0 ? 'Meta anterior' : 'Meta siguiente'}
        layout={{ width: 44, minHeight: 44, paddingHorizontal: 0 }}
        onPress={() => setId(items[(index + step + items.length) % items.length]!.goal.id)}
        leftIcon={
          <Icon
            name="arrow"
            layout={{ width: spacing.lg, height: spacing.lg }}
            style={{ rotate: step < 0 ? 180 : 0, tintColor: colors.primary }}
          />
        }
      />
    ) : null
  return (
    <>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        {arrow(-1)}
        <Text
          {...typography.titleLg}
          layout={{ flex: 1 }}
          textAlign="center"
          color={colors.onSurface}
        >
          {item.goal.title}
        </Text>
        {arrow(1)}
      </View>
      <GoalProjection
        key={key}
        custom={amounts[key]}
        setCustom={(amount) => setAmounts((prev) => ({ ...prev, [key]: amount }))}
        item={item}
        cycle={cycle}
        today={today}
        onContribute={(amount) => onContribute(item, amount)}
      />
    </>
  )
}

function GoalProjection({
  custom,
  setCustom,
  item,
  cycle,
  today,
  onContribute,
}: {
  custom?: number
  setCustom: (value?: number) => void
  item: GoalProgress
  cycle: ResolvedPayCycle
  today: string
  onContribute: (amount: number) => void
}) {
  const { colors, fonts, spacing, typography, radii, fontScale } = useTheme()
  const [selected, setSelected] = useState<number>()
  const timeline = useMemo(() => goalTimeline(item, cycle, today), [item, cycle, today])
  const change = (value?: number) => {
    setSelected(undefined)
    setCustom(value)
  }
  const amount = custom ?? timeline.suggested
  const { count, finish, points } = projectGoal(item, timeline, amount)
  const { target, saved, remaining, goal } = item
  const deadline = goal.targetDateISO
  const difference = finish && deadline ? daysBetweenISO(deadline, finish) : undefined
  const late = difference !== undefined && difference > 0
  const timing =
    difference === undefined
      ? undefined
      : difference === 0
        ? 'Justo en la fecha objetivo'
        : `${Math.abs(difference)} ${Math.abs(difference) === 1 ? 'día' : 'días'} ${late ? 'después' : 'antes'}`
  const noun = payCycleCopy(cycle).noun
  const label =
    cycle.source === 'estimated'
      ? 'Aporte mensual estimado'
      : `Aporte por ${noun === 'ciclo' ? 'cobro' : noun}`
  const result = !count
    ? 'Sin aportes'
    : finish === today
      ? 'Hoy'
      : finish
        ? formatSpanishDate(finish)
        : `${count} aportes`
  const height = spacing.xl * 3
  const targetRatio = (value: number) =>
    Math.max(spacing.xs, Math.round((height * value) / Math.max(1, target)))
  const columns = [{ saved, date: today, deadline: false, reached: false }, ...points]
  const active = selected === undefined ? undefined : columns[selected]
  const comparison = deadline
    ? `Objetivo · ${formatSpanishDate(deadline)}`
    : 'Referencia de 6 aportes'
  const ticks = Math.min(points.length, fontScale > 1.1 ? 2 : 3)
  const labels = new Set(
    Array.from({ length: ticks }, (_, i) => Math.round(((i + 1) * points.length) / ticks)),
  )
  const deposit = Math.min(amount, Math.ceil(remaining))
  const balance = formatCOP(saved)
  const row = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
  } as const
  return (
    <View layout={{ gap: spacing.xs }}>
      <View layout={{ alignItems: 'center', gap: spacing.xxs, paddingBottom: spacing.md }}>
        <Text
          {...(balance.length * fontScale > 12 ? typography.headlineLg : typography.displayLg)}
          font={fonts.tabularBold}
          textAlign="center"
          color={colors.onSurface}
        >
          {balance}
        </Text>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant} textAlign="center">
          {`de ${formatCOP(target)} · ${Math.min(99, Math.round(item.progress * 100))} % ahorrado`}
        </Text>
      </View>
      <View layout={row}>
        <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
          {active
            ? selected === 0
              ? 'Saldo actual'
              : formatSpanishDate(active.date)
            : finish
              ? `Meta en ${count} ${count === 1 ? 'aporte' : 'aportes'}`
              : 'Proyección'}
        </Text>
        <Text {...typography.titleLg} color={colors.primary}>
          {active ? formatCOP(active.saved) : result}
        </Text>
      </View>
      {points.length ? (
        <View layout={{ gap: spacing.xs }}>
          <ChartColumns count={columns.length} onSelect={setSelected}>
            {columns.map((point, i) => (
              <ChartColumn
                key={i === 0 ? 'current' : point.date}
                height={height + spacing.md}
                gap={spacing.xs}
                id={i === 0 ? 'goal-current' : `goal-payday-${point.date}`}
                label={[
                  `${i === 0 ? 'Saldo actual' : formatSpanishDate(point.date)} · ${formatCOP(point.saved)}`,
                  point.deadline && comparison,
                  selected === i && 'Seleccionado',
                ]
                  .filter(Boolean)
                  .join('. ')}
                onPress={() => setSelected(selected === i ? undefined : i)}
              >
                {point.deadline ? (
                  <View
                    layout={{
                      position: 'absolute',
                      right: 0,
                      top: 0,
                      height: height + spacing.xs,
                      justifyContent: 'space-between',
                    }}
                  >
                    {dashes.map((dash) => (
                      <View
                        key={dash}
                        layout={{ width: 2, height: spacing.xs }}
                        style={{ background: colors.onPrimaryContainer, cornerRadius: radii.full }}
                      />
                    ))}
                  </View>
                ) : null}
                <View
                  layout={{
                    width: '72%',
                    maxWidth: spacing.xl,
                    height: targetRatio(point.saved),
                  }}
                  style={{
                    cornerRadius: radii.sm,
                    background: i === 0 ? colors.onPrimaryContainer : colors.primary,
                    opacity: active
                      ? active === point
                        ? 1
                        : 0.28
                      : point.reached || i === 0
                        ? 1
                        : point.saved >= target
                          ? 0.18
                          : 0.55,
                  }}
                />
                <View
                  layout={{
                    height: spacing.xs,
                    width: '72%',
                    maxWidth: spacing.xl,
                  }}
                  style={{
                    cornerRadius: radii.full,
                    background: active === point ? colors.primary : undefined,
                  }}
                />
              </ChartColumn>
            ))}
          </ChartColumns>
          <View layout={{ flexDirection: 'row' }}>
            {columns.map(({ date }, i) => {
              const last = i === points.length
              const year = date.slice(0, 4)
              return (
                <View
                  key={i === 0 ? 'current' : date}
                  layout={{
                    flex: 1,
                    alignItems: i === 0 ? 'flex-start' : last ? 'flex-end' : 'center',
                  }}
                >
                  {i === 0 || labels.has(i) ? (
                    <Text
                      {...typography.labelMd}
                      color={colors.onSurfaceVariant}
                      layout={{ width: spacing.xl * 4 * fontScale }}
                      textAlign={i === 0 ? 'start' : last ? 'end' : 'center'}
                    >
                      {i === 0
                        ? 'Hoy'
                        : last && year !== today.slice(0, 4)
                          ? formatSpanishDate(date)
                          : formatSpanishDate(date, 'short')}
                    </Text>
                  ) : null}
                </View>
              )
            })}
          </View>
        </View>
      ) : null}
      <AmountSlider
        label={label}
        value={amount}
        suggestedMax={timeline.maximum}
        referenceAmount={timeline.suggested}
        onChange={change}
        onChangeEnd={(value) => change(Math.min(Math.ceil(remaining), value))}
      />
      <View layout={row}>
        <View layout={{ flex: 1 }}>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {comparison}
          </Text>
          {timing ? (
            <Text {...typography.labelMd} color={late ? colors.error : colors.primary}>
              {timing}
            </Text>
          ) : null}
        </View>
        <Button
          title="Restablecer"
          size="sm"
          variant="ghost"
          disabled={!active && amount === timeline.suggested}
          layout={{ minHeight: 44, paddingHorizontal: 0 }}
          onPress={() => change(undefined)}
        />
      </View>
      <Button
        title="Apartar dinero"
        fullWidth
        disabled={!deposit}
        onPress={() => onContribute(deposit)}
      />
    </View>
  )
}
