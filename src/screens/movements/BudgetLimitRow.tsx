import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import { AmountSlider, Button } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import { budgetPace, budgetScale } from './budgetPace'

interface BudgetLimitRowProps {
  category: string
  todayISO: string
  spent: number
  limit: number
  submitted: boolean
  register: (field: MoneyInputHandle | null) => void
  onChange: (value: number) => void
  onRemove: () => void
}

export function BudgetLimitRow({
  category,
  todayISO,
  spent,
  limit,
  submitted,
  register,
  onChange,
  onRemove,
}: BudgetLimitRowProps) {
  const { colors, typography, fonts, radii, spacing } = useTheme()
  const input = useRef<MoneyInputHandle | null>(null)
  const pace = budgetPace(todayISO, spent, limit)
  // Keep the axis fixed across consecutive drags. Typing an exact limit can rescale it.
  const [drag, setDrag] = useState<{ value: number; maximum: number } | null>(null)
  const maximum = drag?.value === limit ? drag.maximum : budgetScale(limit, spent)
  const over = pace.status === 'over'
  const ahead = pace.status === 'ahead' || pace.status === 'exhausted'
  const color = over ? colors.error : ahead ? colors.warning : colors.primary
  const detail = over
    ? `Excedido por ${formatCOP(-pace.remaining)}`
    : pace.status === 'exhausted'
      ? 'Límite alcanzado'
      : pace.status === 'unset'
        ? 'Sin límite definido'
        : `Quedan ${formatCOP(pace.remaining)}${pace.remainingDays > 1 ? ` · ${formatCOP(pace.daily)}/día` : ' para hoy'}`
  return (
    <View layout={{ paddingBottom: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text {...typography.titleMd} color={colors.onSurface} layout={{ flex: 1 }}>
          {category}
        </Text>
        <Button
          title="Quitar"
          variant="ghost"
          size="sm"
          accessibilityLabel={`Quitar límite de ${category}`}
          onPress={onRemove}
        />
      </View>
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}
      >
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Límite
        </Text>
        <MoneyInput
          ref={(field) => {
            input.current = field
            register(field)
          }}
          layout={{ flex: 1, minWidth: 200 }}
          accessibilityLabel={`Límite de ${category}`}
          value={limit}
          initialEmptyIfZero
          onChangeValue={(value) => {
            setDrag(null)
            onChange(value)
          }}
        />
      </View>
      {submitted && !limit ? (
        <Text {...typography.bodySm} color={colors.error}>{`Ponle un límite a ${category}.`}</Text>
      ) : null}
      {/* Keep both ends of the slider beyond Android's edge-back gesture. */}
      <View layout={{ marginHorizontal: spacing.lg }}>
        <AmountSlider
          label={`límite de ${category}`}
          externalInput={input}
          value={limit}
          suggestedMax={maximum}
          onChange={(amount) => {
            setDrag({ value: amount, maximum })
            onChange(amount)
          }}
          renderRail={(range) => {
            const used = Math.min(100, (spent * 100) / range)
            const end = Math.min(100, (limit * 100) / range)
            const mark = Math.min(100, (pace.expected * 100) / range)
            return (
              <View layout={{ height: 28, justifyContent: 'center' }}>
                <View
                  layout={{ height: 10, flexDirection: 'row', overflow: 'hidden' }}
                  style={{
                    background: colors.surfaceContainerHigh,
                    cornerRadius: radii.full,
                  }}
                >
                  {/* Spent without a limit yet: the chart neutral for spend (moto
                      «otro», assistant expense columns) — readable on this
                      surfaceContainerHigh track; outlineVariant and
                      surfaceContainerHigh would merge into it. */}
                  {used > 0 ? (
                    <View
                      layout={{ flex: used }}
                      style={{ background: limit ? color : colors.onSurfaceVariant }}
                    />
                  ) : null}
                  {end > used ? (
                    <View
                      layout={{ flex: end - used }}
                      style={{ background: colors.primaryContainer }}
                    />
                  ) : null}
                  <View layout={{ flex: 100 - Math.max(end, used) }} />
                </View>
                {limit > 0 ? (
                  <View
                    layout={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: 0,
                      bottom: 0,
                      flexDirection: 'row',
                    }}
                  >
                    <View layout={{ flex: mark }} />
                    <View
                      layout={{ width: 4, marginHorizontal: -2, borderWidth: 1 }}
                      style={{
                        background: colors.onSurface,
                        borderColor: colors.surface,
                        cornerRadius: radii.full,
                      }}
                    />
                    <View layout={{ flex: 100 - mark }} />
                  </View>
                ) : null}
              </View>
            )
          }}
        />
      </View>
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
          {...typography.labelMd}
          font={fonts.tabularRegular}
          color={colors.onSurface}
        >{`Gastado ${formatCOP(spent)}`}</Text>
        {limit > 0 ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <View layout={{ width: 2, height: 12 }} style={{ background: colors.onSurface }} />
            <Text
              {...typography.bodySm}
              color={colors.onSurfaceVariant}
            >{`Ritmo al día ${pace.day} · ${formatCOP(pace.expected)}`}</Text>
          </View>
        ) : null}
      </View>
      <Text
        {...typography.bodySm}
        layout={{ marginTop: spacing.xs }}
        color={over ? colors.error : ahead ? colors.onWarningContainer : colors.onSurfaceVariant}
      >
        {pace.status === 'ahead' ? `Sobre el ritmo · ${detail}` : detail}
      </Text>
      <View
        layout={{ height: 1, marginTop: spacing.lg }}
        style={{ background: colors.outlineVariant }}
      />
    </View>
  )
}
