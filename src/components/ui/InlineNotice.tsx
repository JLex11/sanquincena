import { Text } from 'nitro-ui-renderer'
import { type LayoutProps, useTheme } from '../../theme/tokens'
import { Button } from './Button'
import { EnteringView } from './EnteringView'

export type InlineNoticeTone = 'error' | 'success' | 'neutral'

export interface InlineNoticeAction {
  label: string
  onPress: () => void
  accessibilityLabel?: string
}

export interface InlineNoticeProps {
  message: string
  tone?: InlineNoticeTone
  action?: InlineNoticeAction
  layout?: LayoutProps
}

/**
 * Inline success, error or advisory text with the standard entrance. Keyed by
 * message so a new message replays the enter transition in place.
 */
export function InlineNotice({ message, tone = 'neutral', action, layout }: InlineNoticeProps) {
  const { colors, spacing, typography } = useTheme()
  const color =
    tone === 'error' ? colors.error : tone === 'success' ? colors.primary : colors.onSurfaceVariant

  return (
    <EnteringView key={message} layout={{ gap: spacing.xs, ...layout }}>
      <Text {...typography.bodySm} color={color}>
        {message}
      </Text>
      {action ? (
        <Button
          title={action.label}
          accessibilityLabel={action.accessibilityLabel}
          variant="ghost"
          size="sm"
          layout={{ alignSelf: 'flex-start', minHeight: 44 }}
          onPress={action.onPress}
        />
      ) : null}
    </EnteringView>
  )
}
