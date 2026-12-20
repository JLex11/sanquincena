import {
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { registerSidebarExclusion } from '../../components/ui/sidebarGestureExclusion'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import { type PaymentDay, type paymentHistogram, paymentIndexAt } from './paymentHistogramModel'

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
  const ref = useRef<ViewRef | null>(null)
  const [tap] = useState(() => new TapGestureRecognizer())
  const gestures = useMemo(() => [tap], [tap])
  const toggle = () => onSelect(selected ? undefined : day.dateISO)
  const action = useRef(toggle)
  action.current = toggle
  useEffect(() => {
    tap.onTap = () => action.current()
    return () => tap.dispose()
  }, [tap])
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
  useAccessibility(ref, label, 'button', true, false, toggle, `payment-day-${day.dateISO}`)
  const height = spacing.xl * 2
  const risk = day.breach || day.pocketShortfall
  const tint = risk ? colors.error : colors.primary
  return (
    <View
      ref={ref}
      isUserInteractionEnabled
      gestureRecognizers={gestures}
      layout={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'flex-end',
        height: height + spacing.sm,
        gap: spacing.xs,
      }}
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
          background: selected || risk ? tint : undefined,
          cornerRadius: radii.full,
        }}
      />
    </View>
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
  const track = useRef<ViewRef | null>(null)
  const latest = useRef({ days, onSelect })
  latest.current = { days, onSelect }
  const pan = useMemo(() => {
    const gesture = new PanGestureRecognizer()
    gesture.gestureRecognizerShouldBegin = (recognizer, view) => {
      const { x, y } = recognizer.translation(view)
      return Math.abs(x) > Math.abs(y)
    }
    gesture.onPan = (recognizer, view) => {
      if (
        recognizer.state !== GestureRecognizerState.Began &&
        recognizer.state !== GestureRecognizerState.Changed
      )
        return
      const current = latest.current
      const index = paymentIndexAt(
        recognizer.locationInAttachedView().x,
        view.getFrame().width,
        current.days.length,
      )
      if (index !== null) current.onSelect(current.days[index].dateISO)
    }
    return gesture
  }, [])
  useEffect(() => () => pan.dispose(), [pan])
  useEffect(() => registerSidebarExclusion(() => track.current), [])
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
      <View
        ref={track}
        isUserInteractionEnabled
        gestureRecognizers={[pan]}
        layout={{ flexDirection: 'row', width: '100%' }}
      >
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
      </View>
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
