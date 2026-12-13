import { Text, View } from 'nitro-ui-renderer'
import { Badge } from '../../../../components/ui'
import type { QueryScope } from '../../../../domain/chat/query/types'
import { useTheme } from '../../../../theme/tokens'
import { scopeBadgeTone, scopeLabel } from './answerLabels'

export interface ScopeBadgeProps {
  scope?: QueryScope
}

export function ScopeBadge({ scope }: ScopeBadgeProps) {
  const label = scopeLabel(scope)
  const tone = scopeBadgeTone(scope)
  if (!label || !tone) return null
  return <Badge label={label} tone={tone} layout={{ flexShrink: 0 }} />
}

export function AnswerDivider() {
  const { colors } = useTheme()
  return <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
}

export function AnswerAmount({ label, negative = false }: { label: string; negative?: boolean }) {
  const { colors, fonts, typography, fontScale } = useTheme()
  const length = label.length * fontScale
  const size =
    length > 16
      ? typography.titleLg
      : length > 12
        ? typography.headlineLg
        : typography.displayLgMobile
  return (
    <Text {...size} font={fonts.tabularBold} color={negative ? colors.error : colors.primary}>
      {label}
    </Text>
  )
}

export interface MetaChipProps {
  /** Short passive fact (date, count, quota, totals). Keep it to one short line. */
  label: string
  /** Optional 8dp status dot before the label; the label still carries the meaning. */
  dotColor?: string
  /** Amount-bearing chips use tabular figures so digits do not reflow. */
  tabular?: boolean
}

/**
 * Passive meta pill for short extra facts inside an answer.
 * Not pressable and without its own accessibility role: it is visual
 * compression only, and the surrounding summary already announces the data.
 */
export function MetaChip({ label, dotColor, tabular = false }: MetaChipProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        alignSelf: 'flex-start',
        flexShrink: 1,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
      }}
      style={{ background: colors.surfaceContainerLow, cornerRadius: radii.full }}
    >
      {dotColor ? (
        <View
          layout={{ width: spacing.sm, height: spacing.sm, flexShrink: 0 }}
          style={{ background: dotColor, cornerRadius: radii.full }}
        />
      ) : null}
      <Text
        color={colors.onSurfaceVariant}
        font={tabular ? fonts.tabularBold : undefined}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={tabular ? undefined : typography.labelMd.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
      >
        {label}
      </Text>
    </View>
  )
}
