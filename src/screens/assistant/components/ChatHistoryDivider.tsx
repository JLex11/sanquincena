import { Text, View } from 'nitro-ui-renderer'
import { Icon } from '../../../assets/icons'
import { addDaysISO, formatSpanishDate } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'

export interface ChatHistoryDividerProps {
  label: string
  /** Optional second line, used when the archive is still empty. */
  hint?: string
  /** The pull is looking for an older conversation. */
  loading?: boolean
  /** There are no more archived conversations. */
  empty?: boolean
}

function localDateISO(timestamp: string): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp.slice(0, 10)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** Label for the separator below a block of previous messages. */
export function historyDateLabel(updatedAtISO: string, todayISO: string): string {
  const dateISO = localDateISO(updatedAtISO)
  const dateLabel =
    dateISO === todayISO
      ? 'Hoy'
      : dateISO === addDaysISO(todayISO, -1)
        ? 'Ayer'
        : formatSpanishDate(
            dateISO,
            dateISO.slice(0, 4) === todayISO.slice(0, 4) ? 'short' : 'medium',
          )
  return dateLabel
}

export function historyDividerLabel(updatedAtISO: string, todayISO: string) {
  return `Mensajes anteriores · ${historyDateLabel(updatedAtISO, todayISO)}`
}
/**
 * Hairline separator between archived messages and the active conversation.
 * It carries the themed history icon that replaces the native pull spinner.
 */
export function ChatHistoryDivider({ label, hint, empty = false }: ChatHistoryDividerProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ paddingBottom: spacing.xs }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          paddingHorizontal: spacing.pageMargin,
          paddingVertical: spacing.md,
        }}
      >
        <View layout={{ flex: 1, height: 1 }} style={{ background: colors.outlineVariant }} />
        <View
          layout={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
        >
          <Icon
            name="timeline"
            resizeMode="contain"
            layout={{ width: 14, height: 14 }}
            style={{ tintColor: empty ? colors.onSurfaceVariant : colors.primary }}
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {label}
          </Text>
        </View>
        <View layout={{ flex: 1, height: 1 }} style={{ background: colors.outlineVariant }} />
      </View>
      {hint !== undefined ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          textAlign="center"
          numberOfLines={2}
          layout={{ paddingHorizontal: spacing.pageMargin }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  )
}
