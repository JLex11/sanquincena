import { Text, View } from 'nitro-ui-renderer'
import { Fragment, type ReactNode } from 'react'
import type { PresentationBlock } from '../../../../domain/assistantViews'
import { formatCOP } from '../../../../domain/format'
import { useTheme } from '../../../../theme/tokens'
import { type AnswerAmountTone, AnswerDivider, MetricGridCell } from './answerParts'

type Slots = {
  [Source in PresentationBlock['source']]?: (block: PresentationBlock) => ReactNode
}

/** Only the validated recipe controls order. Values and handlers stay in the owning card. */
export function PresentationBlocks({
  blocks,
  slots,
}: {
  blocks: readonly PresentationBlock[]
  slots: Slots
}) {
  return blocks.map((block) => (
    <Fragment key={block.source}>{slots[block.source]?.(block)}</Fragment>
  ))
}

export function InsightBlock({ text, lines }: { text?: string; lines?: number }) {
  const { colors, typography } = useTheme()
  return text ? (
    <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={lines}>
      {text}
    </Text>
  ) : null
}

interface GridAmount {
  id?: string
  label: string
  amount: number
  tone?: AnswerAmountTone
}

export function MetricGridBlock({
  rows,
  divider = false,
}: {
  rows: readonly GridAmount[]
  divider?: boolean
}) {
  const { spacing } = useTheme()
  const pairs: ReactNode[] = []
  for (let i = 0; i < rows.length; i += 2) {
    const first = rows[i]!
    pairs.push(
      <View key={first.id ?? first.label} layout={{ flexDirection: 'row', gap: spacing.lg }}>
        {rows.slice(i, i + 2).map((row) => (
          <MetricGridCell
            key={row.id ?? row.label}
            label={row.label}
            value={formatCOP(row.amount)}
            tone={row.tone ?? (row.amount < 0 ? 'negative' : 'default')}
          />
        ))}
      </View>,
    )
  }
  return (
    <View layout={{ gap: spacing.md }}>
      {divider ? <AnswerDivider /> : null}
      {pairs}
    </View>
  )
}
