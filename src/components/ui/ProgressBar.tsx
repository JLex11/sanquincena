import { View } from 'nitro-ui-renderer'
import { type LayoutProps, useTheme } from '../../theme/tokens'

export interface ProgressBarProps {
  /** 0..1. Values outside the range are clamped. */
  value: number
  height?: number
  tone?: 'primary' | 'warning' | 'error'
  layout?: LayoutProps
}

/** Thin progress track shared by goals and budgets. */
export function ProgressBar({ value, height = 6, tone = 'primary', layout }: ProgressBarProps) {
  const { colors, radii } = useTheme()
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
  const color =
    tone === 'error' ? colors.error : tone === 'warning' ? colors.warning : colors.primary

  return (
    <View
      layout={{ width: '100%', height, overflow: 'hidden', ...layout }}
      style={{ background: colors.outlineVariant, cornerRadius: radii.full }}
    >
      <View
        layout={{ width: `${safeValue * 100}%`, height }}
        style={{ background: color, cornerRadius: radii.full }}
      />
    </View>
  )
}
