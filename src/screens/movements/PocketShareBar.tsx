import { View } from 'nitro-ui-renderer'
import { POCKET_BAR_HEIGHT } from '../../components/ui/sidebarGesture'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { useTheme } from '../../theme/tokens'

export interface PocketShareBarProps {
  segments: readonly { id: string; balance: number; color: string; label?: string }[]
  selectedId?: string
  onSelect?: (id: string) => void
}

function ShareTarget({
  id,
  weight,
  onSelect,
  color,
  selected,
  label,
  dimmed,
}: {
  id: string
  weight: number
  onSelect: (id: string) => void
  color: string
  selected: boolean
  label?: string
  dimmed: boolean
}) {
  const { spacing, radii } = useTheme()
  const activate = () => onSelect(id)
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress: activate })
  useAccessibility(
    viewRef,
    selected ? `${label} Seleccionado.` : label,
    'button',
    true,
    false,
    activate,
    `pocket-share-${id}`,
  )
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{ flex: weight, height: POCKET_BAR_HEIGHT, justifyContent: 'center' }}
    >
      <View
        layout={{ height: selected ? spacing.xl + spacing.sm : dimmed ? spacing.lg : spacing.xl }}
        style={{ background: color, cornerRadius: radii.sm, opacity: dimmed ? 0.58 : 1 }}
      />
    </View>
  )
}

export function PocketShareBar({ segments, selectedId, onSelect }: PocketShareBarProps) {
  const { spacing, radii } = useTheme()
  const visible = segments.filter((s) => s.balance > 0)
  const total = visible.reduce((sum, s) => sum + s.balance, 0)
  if (!total) return null
  return (
    <View
      layout={{ width: '100%', flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }}
      style={{ cornerRadius: onSelect ? 0 : radii.sm }}
    >
      {visible.map(({ id, balance, color, label }) => {
        const weight = (balance / total) * 100
        return onSelect ? (
          <ShareTarget
            key={id}
            id={id}
            color={color}
            weight={weight}
            selected={selectedId === id}
            label={label}
            dimmed={selectedId !== undefined && selectedId !== id}
            onSelect={onSelect}
          />
        ) : (
          <View
            key={id}
            layout={{ flex: weight, height: spacing.lg }}
            style={{ background: color }}
          />
        )
      })}
    </View>
  )
}
