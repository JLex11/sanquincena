import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useState } from 'react'
import { FloatingPill, useAppSidebar } from '../../../components/ui'
import { useTheme } from '../../../theme/tokens'
import type { ContextChip } from './chatLayout'

export interface ContextBarProps {
  chips: readonly ContextChip[]
  /** Fills the composer and focuses it; chips never send on their own. */
  onPick: (prompt: string) => void
}

type ContextListTypes = { chip: ContextChip }

const FLOATING_RAIL_HEIGHT = 44

export function ContextBar({ chips, onPick }: ContextBarProps) {
  const sidebar = useAppSidebar()
  const { colors, fontScale, radii, spacing, typography } = useTheme()
  const [dataSource] = useState(() => createListDataSource<ContextListTypes>())
  const railHeight = Math.ceil(FLOATING_RAIL_HEIGHT * Math.max(1, fontScale))

  const items = useMemo<ListItem<ContextListTypes, 'chip'>[]>(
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

  const renderers = useMemo<ListRenderers<ContextListTypes>>(
    () => ({
      chip: ({ item }) => (
        <View
          layout={{ paddingRight: spacing.xs, justifyContent: 'center', alignItems: 'flex-start' }}
        >
          <FloatingPill
            surface={false}
            shadow={false}
            onPress={() => onPick(item.data.prompt)}
            accessibilityLabel={`Usar sugerencia: ${item.data.label}`}
            layout={{ height: railHeight }}
          >
            <View
              layout={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}
              style={{ background: `${colors.primaryContainer}D9`, cornerRadius: radii.full }}
            >
              <Text
                color={colors.primary}
                fontSize={typography.labelLg.fontSize}
                lineHeight={typography.labelLg.lineHeight}
                fontWeight={typography.labelLg.fontWeight}
                numberOfLines={1}
              >
                {item.data.label}
              </Text>
            </View>
          </FloatingPill>
        </View>
      ),
    }),
    [
      colors.primary,
      colors.primaryContainer,
      radii.full,
      onPick,
      railHeight,
      spacing.xs,
      spacing.sm,
      spacing.md,
      typography.labelLg.fontSize,
      typography.labelLg.fontWeight,
      typography.labelLg.lineHeight,
    ],
  )

  if (chips.length === 0) return null

  return (
    <View
      ref={sidebar?.suggestionRailRef}
      layout={{ flexShrink: 0, width: '100%', height: railHeight }}
    >
      <List
        horizontal
        estimatedItemSize={160}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        dataSource={dataSource}
        renderers={renderers}
        layout={{ flex: 1 }}
      />
    </View>
  )
}
