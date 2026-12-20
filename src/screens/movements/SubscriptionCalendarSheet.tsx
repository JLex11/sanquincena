import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, InlineNotice, SegmentedControl, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { recurrenceCadenceLabel } from '../../domain/recurrence/cadence'
import {
  type Subscription,
  subscriptionImpact,
  subscriptionPatterns,
} from '../../domain/recurrence/subscriptions'
import { hapticSelection } from '../../native/haptics'
import type {
  PlataStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useProjection, useTodayISO } from '../../state/financialSelectors'
import type { RecurrenceContextValue } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { calendarDays } from './calendarDates'
import { subscriptionCalendar } from './subscriptionCalendar'

type Month = ReturnType<typeof subscriptionCalendar>[number]

function BillingGrid({
  month,
  selected,
  today,
  onSelect,
}: {
  month: Month
  selected?: string
  today: string
  onSelect: (date: string) => void
}) {
  const { colors, spacing, typography, radii } = useTheme()
  const dates = calendarDays(month.month)
  const totals = new Map<string, number>()
  for (const { dateISO, amount } of month.charges)
    totals.set(dateISO, (totals.get(dateISO) ?? 0) + amount)
  return (
    <View>
      <View layout={{ flexDirection: 'row', paddingVertical: spacing.xs }}>
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((name) => (
          <Text
            key={name}
            {...typography.labelSm}
            color={colors.onSurfaceVariant}
            layout={{ flex: 1 }}
            textAlign="center"
          >
            {name}
          </Text>
        ))}
      </View>
      {[0, 7, 14, 21, 28, 35].map((start) => {
        const week = dates.slice(start, start + 7)
        if (!week.some((date) => date?.startsWith(month.month))) return null
        return (
          <View key={start} layout={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
            {week.map((date, i) => {
              if (!date?.startsWith(month.month))
                return <View key={date ?? `empty-${i}`} layout={{ flex: 1 }} />
              const day = String(Number(date.slice(8)))
              const amount = totals.get(date)
              const active = date === selected
              if (!amount)
                return (
                  <Text
                    key={date}
                    {...typography.bodyMd}
                    textAlign="center"
                    color={
                      date === today
                        ? colors.primary
                        : date < today
                          ? colors.outline
                          : colors.onSurfaceVariant
                    }
                    layout={{ flex: 1 }}
                  >
                    {day}
                  </Text>
                )
              return (
                <Button
                  key={date}
                  variant="ghost"
                  size="sm"
                  layout={{ flex: 1, paddingHorizontal: 0, paddingVertical: 0 }}
                  accessibilityIdentifier={`subscription-day-${date}`}
                  accessibilityLabel={`${formatSpanishDate(date)}. ${formatCOP(amount)} en cobros. ${active ? 'Ver mes completo' : 'Ver cobros del día'}`}
                  onPress={() => onSelect(date)}
                  leftIcon={
                    <View
                      layout={{
                        width: 36,
                        height: 36,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      style={{
                        background: active ? colors.primary : colors.primaryContainer,
                        cornerRadius: radii.full,
                      }}
                    >
                      <Text
                        {...typography.titleMd}
                        color={active ? colors.onPrimary : colors.onPrimaryContainer}
                      >
                        {day}
                      </Text>
                      <View
                        layout={{ position: 'absolute', bottom: 3, width: 4, height: 4 }}
                        style={{
                          cornerRadius: radii.full,
                          background: active ? colors.onPrimary : colors.primary,
                        }}
                      />
                    </View>
                  }
                />
              )
            })}
          </View>
        )
      })}
    </View>
  )
}

export function SubscriptionCalendarSheet({ recurrence }: { recurrence: RecurrenceContextValue }) {
  const navigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ControlSheet'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { colors, fonts, spacing, typography, fontScale } = useTheme()
  const { patterns, suggestions, draftFor, dismiss } = recurrence
  const { rules } = useFinancialState()
  const today = useTodayISO()
  const projection = useProjection('year')
  const candidates = useMemo(
    () => subscriptionPatterns(patterns, suggestions, rules, today),
    [patterns, suggestions, rules, today],
  )
  const [review, setReview] = useState(false)
  const possibleCount = candidates.filter((item) => !item.confirmed).length
  const possible = possibleCount > 0 && (review || possibleCount === candidates.length)
  const subscriptions = useMemo(
    () => candidates.filter((item) => item.confirmed !== possible),
    [candidates, possible],
  )
  const scheduled = subscriptions.some((item) => item.coveredByRuleId !== undefined)
  const months = useMemo(
    () => subscriptionCalendar(subscriptions, today, scheduled ? projection.timelineEvents : []),
    [subscriptions, today, scheduled, projection],
  )
  const annual = subscriptions.reduce((sum, item) => sum + subscriptionImpact(item), 0)
  const [chosen, setChosen] = useState<string>()
  const [day, setDay] = useState<string>()
  const [all, setAll] = useState(false)
  const month =
    months.find((item) => item.month === chosen) ??
    months.find((item) => item.charges.length) ??
    months[0]!
  const selected = month.charges.some((charge) => charge.dateISO === day) ? day : undefined
  const charges = selected
    ? month.charges.filter((charge) => charge.dateISO === selected)
    : month.charges
  const total = charges.reduce((sum, item) => sum + item.amount, 0)
  const arrow = (delta: number) => {
    const next = months[months.indexOf(month) + delta]
    return (
      <Button
        variant="ghost"
        accessibilityLabel={delta < 0 ? 'Mes anterior' : 'Mes siguiente'}
        layout={{ width: 44, paddingHorizontal: 0 }}
        disabled={!next}
        onPress={() => {
          if (!next) return
          hapticSelection()
          setChosen(next.month)
          setDay(undefined)
          setAll(false)
        }}
        leftIcon={
          <Icon
            name="arrow"
            layout={{ width: 16, height: 16 }}
            style={{ tintColor: colors.primary, rotate: delta < 0 ? 180 : 0 }}
          />
        }
      />
    )
  }
  const metric = (label: string, value: number) => (
    <View layout={{ flex: stacked ? undefined : 1, alignItems: 'center', gap: spacing.xs }}>
      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
        {label}
      </Text>
      <Text
        {...typography.headlineMd}
        font={fonts.tabularBold}
        color={colors.onSurface}
        textAlign="center"
      >
        {formatCOP(value)}
      </Text>
    </View>
  )
  const row = (item: Subscription, amount: number, date?: string, index = 0) => {
    const id = item.coveredByRuleId
    return (
      <View key={`${item.key}-${date ?? 'all'}-${index}`} layout={{ gap: spacing.xs }}>
        <View
          layout={{ height: 1, marginBottom: spacing.sm }}
          style={{ background: colors.outlineVariant }}
        />
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <View layout={{ flex: 1, gap: spacing.xs }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm,
                flexWrap: 'wrap',
              }}
            >
              {date ? (
                <Text {...typography.labelMd} color={colors.primary}>
                  {date === today ? 'Hoy' : formatSpanishDate(date, 'short')}
                </Text>
              ) : null}
              <Text
                {...typography.titleMd}
                layout={{ flex: 1, minWidth: 80 }}
                color={colors.onSurface}
              >
                {item.title}
              </Text>
              <Text {...typography.titleMd} font={fonts.tabularBold} color={colors.onSurface}>
                {formatCOP(amount)}
              </Text>
            </View>
            <Text
              {...typography.bodySm}
              color={colors.onSurfaceVariant}
            >{`${possible ? (id ? 'Programado' : 'Estimado') : 'Cobro'} ${recurrenceCadenceLabel(item.cadence)} · ${formatCOP(subscriptionImpact(item))} al año`}</Text>
          </View>
          {!possible && id ? (
            <Button
              variant="ghost"
              size="sm"
              layout={{ width: 44, paddingHorizontal: 0 }}
              accessibilityLabel={`Editar ${item.title}`}
              onPress={() => root.navigate('MovimientoFormSheet', { ruleId: id })}
              leftIcon={
                <Icon
                  name="edit"
                  layout={{ width: 17, height: 17 }}
                  style={{ tintColor: colors.primary }}
                />
              }
            />
          ) : null}
        </View>
        {possible ? (
          <View layout={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
            {id !== undefined ? (
              <Button
                variant="ghost"
                size="sm"
                title="Revisar como suscripción"
                accessibilityLabel={`Revisar como suscripción ${item.title}`}
                onPress={() =>
                  root.navigate('MovimientoFormSheet', { ruleId: id, subscription: true })
                }
              />
            ) : (
              <>
                <Button
                  variant="tonal"
                  size="sm"
                  title="Programar"
                  accessibilityLabel={`Programar ${item.title}`}
                  onPress={() =>
                    root.navigate('MovimientoFormSheet', {
                      draft: draftFor(item.pattern),
                      subscription: true,
                      recurrencePatternKey: item.pattern.key,
                    })
                  }
                />
                <Button
                  variant="ghost"
                  size="sm"
                  title="No sugerir"
                  accessibilityLabel={`No sugerir ${item.title}`}
                  onPress={() => dismiss(item.key)}
                />
              </>
            )}
          </View>
        ) : null}
      </View>
    )
  }
  const stacked = fontScale > 1.2 || formatCOP(annual).length > 12
  return (
    <SheetFormLayout
      title="Suscripciones"
      onClose={() => navigation.goBack()}
      fitToContent={false}
      subtitle={possible ? 'Posibles suscripciones según tu historial' : undefined}
      footerPlacement="fixed"
      footer={
        <Button
          fullWidth
          title="Añadir suscripción"
          onPress={() => root.navigate('MovimientoFormSheet', { templateId: 'subscriptions' })}
        />
      }
    >
      {subscriptions.length ? (
        <View layout={{ gap: spacing.sm }}>
          {possibleCount > 0 && possibleCount < candidates.length ? (
            <SegmentedControl<'confirmed' | 'possible'>
              fullWidth
              layout={{ marginBottom: spacing.sm }}
              options={[
                { value: 'confirmed', label: 'Confirmadas' },
                { value: 'possible', label: `Posibles (${possibleCount})` },
              ]}
              value={possible ? 'possible' : 'confirmed'}
              onChange={(value) => {
                setReview(value === 'possible')
                setDay(undefined)
                setChosen(undefined)
                setAll(false)
              }}
            />
          ) : null}
          <View
            layout={{
              flexDirection: stacked ? 'column' : 'row',
              alignItems: 'center',
              gap: spacing.md,
              paddingBottom: spacing.sm,
            }}
          >
            {metric('Promedio mensual', annual / 12)}
            {!stacked ? (
              <View
                layout={{ width: 1, height: 36 }}
                style={{ background: colors.outlineVariant }}
              />
            ) : null}
            {metric('Costo anual estimado', annual)}
          </View>
          {scheduled && projection.error ? (
            <InlineNotice tone="error" message={projection.error} />
          ) : null}
          <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
            {arrow(-1)}
            <View layout={{ flex: 1, alignItems: 'center' }}>
              <Text {...typography.titleLg} color={colors.onSurface}>
                {formatSpanishDate(`${month.month}-01`, 'monthYear')}
              </Text>
              <Text
                {...typography.bodySm}
                color={colors.onSurfaceVariant}
              >{`${formatCOP(month.total)} en cobros ${possible ? 'posibles' : 'pendientes'}`}</Text>
            </View>
            {arrow(1)}
          </View>
          <BillingGrid
            month={month}
            selected={all ? undefined : selected}
            today={today}
            onSelect={(date) => {
              hapticSelection()
              setDay(!all && selected === date ? undefined : date)
              setChosen(month.month)
              setAll(false)
            }}
          />
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text {...typography.titleMd} layout={{ flex: 1 }} color={colors.onSurface}>
              {all
                ? 'Todas las suscripciones'
                : selected
                  ? `${formatSpanishDate(selected, 'short')} · ${formatCOP(total)}`
                  : 'Cobros del mes'}
            </Text>
            <Button
              variant="ghost"
              size="sm"
              title={all || selected ? 'Ver mes' : `Ver todas (${subscriptions.length})`}
              layout={{ paddingHorizontal: 0 }}
              onPress={() => {
                setAll(!all && !selected)
                setDay(undefined)
              }}
            />
          </View>
          {all ? (
            subscriptions.map((item) => row(item, item.amount))
          ) : charges.length ? (
            charges.map((charge, index) =>
              row(charge.pattern, charge.amount, charge.dateISO, index),
            )
          ) : (
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
              Sin cobros pendientes este mes.
            </Text>
          )}
        </View>
      ) : (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Añade una suscripción para ver sus fechas de cobro y cuánto te cuesta al año. También
          aparecerán posibles suscripciones cuando se repitan pagos en tu historial.
        </Text>
      )}
    </SheetFormLayout>
  )
}
