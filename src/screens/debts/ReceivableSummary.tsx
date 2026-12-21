import { Text, View } from 'nitro-ui-renderer'
import { ShareBar } from '../../components/ShareBar'
import { sharePercent } from '../../components/shareMath'
import { Button } from '../../components/ui'
import { PlanAmount } from '../../components/ui/PlanSummary'
import { formatCOP } from '../../domain/format'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import type { CollectionBucket, receivableBreakdown } from './receivableBreakdown'

export function ReceivableSummary({
  breakdown,
  selected,
  onChange,
}: {
  breakdown: ReturnType<typeof receivableBreakdown>
  selected?: CollectionBucket
  onChange: (bucket?: CollectionBucket) => void
}) {
  const { colors, spacing, fonts, typography, radii, fontScale } = useTheme()
  const { totals, total, outstanding } = breakdown
  const categories = [
    { id: 'recovered', name: 'Recuperado', color: colors.primary },
    { id: 'pending', name: 'Pendiente', color: colors.outline },
    { id: 'overdue', name: 'Vencido', color: colors.error },
  ] as const
  const segments = categories.map((category) => {
    const balance = totals[category.id]
    return { ...category, balance, label: `${category.name}, ${formatCOP(balance)}` }
  })
  const active = segments.find((s) => s.id === selected)
  const select = (id?: string) => {
    const next = segments.find((segment) => segment.id === id)?.id
    if (next !== selected) {
      hapticSelection()
      onChange(next)
    }
  }
  const recovered = totals.recovered
  const amount = active?.balance ?? recovered
  const percent = amount > 0 ? sharePercent(amount, total, amount < total) : '0 %'
  const stacked = fontScale > 1.15 || segments.some((s) => formatCOP(s.balance).length > 10)
  const resetLabel = 'Ver todas las personas'
  // With a bucket active the legend collapses to the chosen segment; the
  // three amounts only live here at rest.
  const legendSegments = active ? segments.filter((s) => s.id === active.id) : segments
  return (
    <View>
      <PlanAmount
        hero
        label={
          active?.id === 'pending'
            ? 'Pendiente sin vencer'
            : (active?.name ?? (outstanding ? 'Total por recibir' : 'Todo recuperado'))
        }
        value={formatCOP(active?.balance ?? (outstanding || recovered))}
        hint={`${percent}${active ? '' : ' recuperado'} de ${formatCOP(total)}`}
      />
      <ShareBar
        segments={segments}
        idPrefix="receivable-share"
        selectedId={selected}
        onSelect={select}
        resetLabel={resetLabel}
      />
      <View layout={{ flexDirection: stacked ? 'column' : 'row' }}>
        {legendSegments.map(({ id, name, color, balance, label }) => {
          const chosen = id === selected
          return (
            <Button
              key={id}
              variant="ghost"
              disabled={!balance}
              layout={{
                flex: stacked ? undefined : 1,
                minHeight: 44,
                paddingHorizontal: 0,
                paddingVertical: spacing.xs,
              }}
              accessibilityIdentifier={`receivable-filter-${id}`}
              accessibilityLabel={chosen ? `${label}. Ver todas las personas` : label}
              onPress={() => select(chosen ? undefined : id)}
              leftIcon={
                <View
                  layout={{
                    flexDirection: stacked ? 'row' : 'column',
                    alignItems: 'center',
                    gap: spacing.xs,
                    ...(stacked ? { flex: 1, justifyContent: 'space-between' as const } : {}),
                  }}
                >
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    <View
                      layout={{ width: 8, height: 8 }}
                      style={{ background: color, cornerRadius: radii.full }}
                    />
                    <Text
                      {...typography.labelMd}
                      color={chosen ? colors.onSurface : colors.onSurfaceVariant}
                    >
                      {name}
                    </Text>
                  </View>
                  <Text
                    {...typography.labelLg}
                    font={fonts.tabularBold}
                    color={id === 'overdue' && balance ? colors.error : colors.onSurface}
                  >
                    {formatCOP(balance)}
                  </Text>
                </View>
              }
            />
          )
        })}
      </View>
      {active ? (
        <Button
          title={resetLabel}
          variant="ghost"
          size="sm"
          accessibilityLabel={`${active.label}. ${resetLabel}`}
          layout={{ minHeight: 44, paddingHorizontal: 0, alignSelf: 'flex-start' }}
          onPress={() => select(undefined)}
        />
      ) : null}
    </View>
  )
}
