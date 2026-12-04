import { View } from 'nitro-ui-renderer'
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
