import { Text, View } from 'nitro-ui-renderer'
import { useTheme } from '../../theme/tokens'
import { useAdaptiveLayout } from './Adaptive'

export interface KeyValueRowProps {
  label: string
  value: string
  strong?: boolean
  negative?: boolean
  /** Use tabular monospace figures for aligned amounts when not already bold. */
  tabular?: boolean
}

export function KeyValueRow({
  label,
  value,
  strong = false,
  negative = false,
  tabular = false,
}: KeyValueRowProps) {
  const { adaptive } = useAdaptiveLayout()
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text
        color={strong ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={strong ? typography.titleMd.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleMd.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? typography.titleMd.fontWeight : typography.bodySm.fontWeight}
        numberOfLines={adaptive ? undefined : 1}
        layout={adaptive ? { flexShrink: 1 } : undefined}
      >
        {label}
      </Text>
      <Text
        color={negative ? colors.error : colors.onSurface}
        font={strong ? fonts.tabularBold : tabular ? fonts.tabularRegular : undefined}
        fontSize={strong ? typography.titleLg.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleLg.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? undefined : typography.bodySm.fontWeight}
        numberOfLines={1}
        layout={{ flexShrink: 1 }}
        textAlign="end"
      >
        {value}
      </Text>
    </View>
  )
}
