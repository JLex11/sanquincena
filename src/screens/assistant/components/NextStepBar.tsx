import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useState } from 'react'
import { FloatingPill } from '../../../components/ui'
import { useTheme } from '../../../theme/tokens'
import type { ContextChip } from './chatLayout'

export interface NextStepBarProps {
  chips: readonly ContextChip[]
  /** Fills the composer and focuses it; chips never send on their own. */
  onPick: (prompt: string) => void
}

type NextStepListTypes = { chip: ContextChip }

const FLOATING_CHIP_HEIGHT = 40
const FLOATING_RAIL_HEIGHT = 44

/**
 * Floating horizontal follow-up chips above the composer after a turn.
 * Matches `FloatingPill` so the conversation glides seamlessly behind them.
 */
export function NextStepBar({ chips, onPick }: NextStepBarProps) {
  const { colors, fontScale, spacing, typography } = useTheme()
  const [dataSource] = useState(() => createListDataSource<NextStepListTypes>())
  const railHeight = Math.ceil(FLOATING_RAIL_HEIGHT * (fontScale > 0 ? fontScale : 1))

  const items = useMemo<ListItem<NextStepListTypes, 'chip'>[]>(
    () =>
      chips.map((chip) => ({
        key: chip.id,
        type: 'chip',
        height: railHeight,
        data: chip,
      })),
    [chips, railHeight],
  )

  useLayoutEffect(() => {
    dataSource.replaceData(items, false)
  }, [dataSource, items])

  const renderers = useMemo<ListRenderers<NextStepListTypes>>(
    () => ({
      chip: ({ item }) => (
        <View
          layout={{ paddingRight: spacing.sm, justifyContent: 'center', alignItems: 'flex-start' }}
        >
          <FloatingPill
            onPress={() => onPick(item.data.prompt)}
            accessibilityLabel={`Siguiente paso: ${item.data.label}`}
            layout={{
              height: FLOATING_CHIP_HEIGHT,
              paddingHorizontal: spacing.md,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text
              color={colors.onSurface}
              fontSize={typography.labelLg.fontSize}
              lineHeight={typography.labelLg.lineHeight}
              fontWeight={typography.labelLg.fontWeight}
              numberOfLines={1}
            >
              {item.data.label}
            </Text>
          </FloatingPill>
        </View>
      ),
    }),
    [
      colors.onSurface,
      onPick,
      spacing.md,
      spacing.sm,
      typography.labelLg.fontSize,
      typography.labelLg.fontWeight,
      typography.labelLg.lineHeight,
    ],
  )

  if (chips.length === 0) return null

  return (
    <List
      horizontal
      estimatedItemSize={160}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      dataSource={dataSource}
      renderers={renderers}
      layout={{ flex: 0, flexShrink: 0, width: '100%', height: railHeight }}
    />
  )
}
