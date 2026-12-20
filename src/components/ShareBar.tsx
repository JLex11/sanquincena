import { View } from 'nitro-ui-renderer'
import { useTheme } from '../theme/tokens'
import { ChartColumn, ChartColumns } from './ChartColumns'
import { shareIndexAt } from './shareMath'
import { SHARE_BAR_HEIGHT } from './ui/sidebarGesture'

interface ShareBarProps {
  idPrefix: string
  resetLabel?: string
  segments: readonly { id: string; balance: number; color: string; label?: string }[]
  selectedId?: string
  onSelect?: (id: string | undefined) => void
  onScrub?: (id: string) => void
}

export function ShareBar({
  segments,
  selectedId,
  onSelect,
  onScrub,
  idPrefix,
  resetLabel = 'Ver total',
}: ShareBarProps) {
  const { spacing, radii } = useTheme()
  const visible = segments.filter((s) => s.balance > 0)
  const total = visible.reduce((sum, s) => sum + s.balance, 0)
  if (!total) return null
  if (!onSelect)
    return (
      <View
        layout={{ width: '100%', flexDirection: 'row', overflow: 'hidden' }}
        style={{ cornerRadius: radii.sm }}
      >
        {visible.map(({ id, balance, color }) => (
          <View
            key={id}
            layout={{ flex: (100 * balance) / total, height: spacing.lg }}
            style={{ background: color }}
          />
        ))}
      </View>
    )
  return (
    <ChartColumns
      count={visible.length}
      indexAt={(x, width) => shareIndexAt(x, width, visible)}
      onSelect={(index) => (onScrub ?? onSelect)(visible[index]!.id)}
    >
      {visible.map(({ id, balance, color, label }) => {
        const selected = selectedId === id
        const dimmed = selectedId !== undefined && !selected
        return (
          <ChartColumn
            key={id}
            id={`${idPrefix}-${id}`}
            label={selected ? `${label ?? id} Seleccionado. ${resetLabel}.` : (label ?? id)}
            onPress={() => onSelect(selected ? undefined : id)}
            weight={(100 * balance) / total}
            height={SHARE_BAR_HEIGHT}
            gap={0}
          >
            <View layout={{ height: SHARE_BAR_HEIGHT, width: '100%', justifyContent: 'center' }}>
              <View
                layout={{
                  height: selected ? spacing.xl + spacing.sm : dimmed ? spacing.lg : spacing.xl,
                }}
                style={{ background: color, cornerRadius: radii.sm, opacity: dimmed ? 0.48 : 1 }}
              />
            </View>
          </ChartColumn>
        )
      })}
    </ChartColumns>
  )
}
