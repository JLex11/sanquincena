import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../assets/icons'
import { ChartColumn, ChartColumns } from '../../components/ChartColumns'
import { Button } from '../../components/ui'
import { daysBetweenISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { useTheme } from '../../theme/tokens'
import type { payrollTimeline } from './payrollTimeline'

const stops = ['01-01', '03-31', '06-30', '09-30', '12-31']

// The rail runs between the centres of the first and last tap targets.
function dayAt(x: number, width: number, count: number) {
  if (width <= 0 || !Number.isFinite(x)) return null
  return Math.round(Math.max(0, Math.min(1, (x / width - 0.1) / 0.8)) * (count - 1))
}

export function PayrollTimelineHero({
  timeline,
  onSelect,
}: {
  timeline: ReturnType<typeof payrollTimeline>
  onSelect: (day: number) => void
}) {
  const { colors, spacing, typography, fonts, radii, fontScale } = useTheme()
  const { dateISO, day, maxDay, today, accrued, projected } = timeline
  const year = dateISO.slice(0, 4)
  const amount = formatCOP(accrued)
  const arrow = (delta: number) => (
    <Button
      variant="ghost"
      layout={{ width: 44, paddingHorizontal: 0 }}
      accessibilityLabel={delta < 0 ? 'Día anterior' : 'Día siguiente'}
      disabled={day + delta < 0 || day + delta > maxDay}
      onPress={() => onSelect(day + delta)}
      leftIcon={
        <Icon
          name="arrow"
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.primary, rotate: delta < 0 ? 180 : 0 }}
        />
      }
    />
  )
  const percent = (100 * day) / maxDay
  return (
    <View layout={{ gap: spacing.xs }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
        {arrow(-1)}
        <Text
          {...typography.titleMd}
          textAlign="center"
          layout={{ flexShrink: 1 }}
          color={colors.onSurface}
        >
          {`Acumulado al ${formatSpanishDate(dateISO)}`}
        </Text>
        {arrow(1)}
      </View>
      <Text
        {...(amount.length * fontScale > 13 ? typography.headlineLg : typography.displayLg)}
        font={fonts.tabularBold}
        color={colors.onSurface}
        textAlign="center"
      >
        {amount}
      </Text>
      <Text {...typography.bodyMd} color={colors.onSurfaceVariant} textAlign="center">
        {dateISO < timeline.employmentStartISO
          ? `Empiezas a acumular el ${formatSpanishDate(timeline.employmentStartISO)}`
          : `de ${formatCOP(projected)} estimados al cierre del año`}
      </Text>
      <View layout={{ marginTop: spacing.sm }}>
        <View
          layout={{ position: 'absolute', left: '10%', right: '10%', top: 13, height: 6 }}
          style={{ cornerRadius: radii.full, background: colors.outlineVariant }}
        >
          <View
            layout={{ width: `${percent}%`, height: 6 }}
            style={{ cornerRadius: radii.full, background: colors.primary }}
          />
          {stops.map((stop) => {
            const index = daysBetweenISO(`${year}-01-01`, `${year}-${stop}`)
            return (
              <View
                key={stop}
                layout={{
                  position: 'absolute',
                  left: `${(100 * index) / maxDay}%`,
                  marginLeft: -4,
                  top: -1,
                  width: 8,
                  height: 8,
                }}
                style={{
                  cornerRadius: radii.full,
                  background: index <= day ? colors.primary : colors.outline,
                }}
              />
            )
          })}
          <View
            layout={{
              position: 'absolute',
              left: `${(100 * today) / maxDay}%`,
              marginLeft: -1,
              width: 2,
              height: 16,
              top: -5,
            }}
            style={{ background: colors.onPrimaryContainer }}
          />
          <View
            layout={{
              position: 'absolute',
              left: `${percent}%`,
              marginLeft: -11,
              top: -8,
              width: 22,
              height: 22,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            style={{ background: colors.primary, cornerRadius: radii.full }}
          >
            <View
              layout={{ width: 10, height: 10 }}
              style={{ background: colors.onPrimary, cornerRadius: radii.full }}
            />
          </View>
        </View>
        <ChartColumns count={maxDay + 1} indexAt={dayAt} onSelect={onSelect}>
          {stops.map((stop) => {
            const date = `${year}-${stop}`
            const index = daysBetweenISO(`${year}-01-01`, date)
            return (
              <ChartColumn
                key={date}
                height={56}
                gap={0}
                label={`Ver acumulado al ${formatSpanishDate(date)}`}
                id={`payroll-${date}`}
                onPress={() => onSelect(index)}
              >
                <Text
                  {...typography.labelMd}
                  color={index === day ? colors.primary : colors.onSurfaceVariant}
                >
                  {formatSpanishDate(date, 'short')}
                </Text>
              </ChartColumn>
            )
          })}
        </ChartColumns>
      </View>
    </View>
  )
}
