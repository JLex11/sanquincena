import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Card } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { isOperatingPocket, maskedPocketAccountRef } from '../../domain/pockets'
import type { Pocket, PocketId } from '../../domain/types'
import { useTheme } from '../../theme/tokens'

const CARD_WIDTH = 272

export interface PocketCarouselProps {
  pockets: readonly Pocket[]
  onSelect: (pocketId: PocketId) => void
  onCreate: () => void
  /** Simple mode hides rates and calls the balance what it is. */
  showRate?: boolean
}

interface PocketCardData {
  kind: 'pocket'
  pocketId: PocketId
  title: string
  caption: string
  accountLabel?: string
  balance: number
  footer: string
  isYield: boolean
  isLast: boolean
}

interface CreateCardData {
  kind: 'create'
  isLast: true
}

type PocketCardItem = PocketCardData | CreateCardData

type PocketListTypes = {
  pocket: PocketCardItem
}

function ratePercentLabel(rateEA: number): string {
  return Number((rateEA * 100).toFixed(2)).toString()
}

function PocketCard({
  data,
  width,
  height,
  marginRight,
  onSelect,
}: {
  data: PocketCardData
  width: number
  height: number
  marginRight: number
  onSelect: (pocketId: PocketId) => void
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  const cardRef = useRef<ViewRef | null>(null)
  const balanceColor = data.isYield
    ? colors.primary
    : data.balance < 0
      ? colors.error
      : colors.onSurface

  useAccessibility(
    cardRef,
    `Bolsillo ${data.title}. ${formatCOP(data.balance)}. ${data.caption}. ${data.footer}. Configurar bolsillo.`,
    'button',
    true,
    false,
    () => onSelect(data.pocketId),
  )

  return (
    <Card
      variant="surface"
      padding={spacing.lg}
      onPress={() => onSelect(data.pocketId)}
      viewRef={cardRef}
      layout={{ width, height, justifyContent: 'space-between', marginRight }}
    >
      <View layout={{ gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          {data.title}
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          {data.caption}
        </Text>
      </View>

      <Text
        color={balanceColor}
        font={fonts.tabularBold}
        fontSize={typography.titleLg.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        numberOfLines={1}
      >
        {formatCOP(data.balance)}
      </Text>

      <Text
        color={data.isYield ? colors.primary : colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {`${data.footer} ›`}
      </Text>
    </Card>
  )
}

function CreatePocketCard({
  width,
  height,
  marginRight,
  onCreate,
}: {
  width: number
  height: number
  marginRight: number
  onCreate: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const cardRef = useRef<ViewRef | null>(null)

  useAccessibility(cardRef, 'Nuevo bolsillo. Crear bolsillo', 'button', true, false, onCreate)

  return (
    <Card
      variant="low"
      padding={spacing.lg}
      onPress={onCreate}
      viewRef={cardRef}
      layout={{ width, height, justifyContent: 'space-between', marginRight }}
    >
      <View layout={{ gap: spacing.xxs }}>
        <Text
          color={colors.onSurface}
          fontSize={typography.titleMd.fontSize}
          lineHeight={typography.titleMd.lineHeight}
          fontWeight={typography.titleMd.fontWeight}
          numberOfLines={1}
        >
          Nuevo bolsillo
        </Text>
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          numberOfLines={1}
        >
          Separa tu dinero por objetivo
        </Text>
      </View>

      <Text
        color={colors.primary}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleLg.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        numberOfLines={1}
      >
        Crear bolsillo +
      </Text>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        Toca para empezar
      </Text>
    </Card>
  )
}

function isPocketCardContentEqual(oldItem: PocketCardItem, newItem: PocketCardItem): boolean {
  if (oldItem === newItem) return true
  if (oldItem.kind !== newItem.kind) return false
  if (oldItem.kind === 'create') return true
  if (newItem.kind === 'create') return false
  return (
    oldItem.pocketId === newItem.pocketId &&
    oldItem.title === newItem.title &&
    oldItem.caption === newItem.caption &&
    oldItem.accountLabel === newItem.accountLabel &&
    oldItem.balance === newItem.balance &&
    oldItem.footer === newItem.footer &&
    oldItem.isYield === newItem.isYield &&
    oldItem.isLast === newItem.isLast
  )
}

/**
 * Horizontal pocket cards inside the vertical screen list. The next card peeks
 * on purpose; it is the only scroll affordance, so no edge gradients are added.
 *
 * Rows are content-compared by the data source so a balance change only rebinds
 * the affected card; the rest keep their recycled native views.
 */
export function PocketCarousel({
  pockets,
  onSelect,
  onCreate,
  showRate = true,
}: PocketCarouselProps) {
  const { spacing, typography } = useTheme()
  const [dataSource] = useState(() =>
    createListDataSource<PocketListTypes>({
      isContentEqualByType: {
        pocket: (oldItem, newItem) => isPocketCardContentEqual(oldItem.data, newItem.data),
      },
    }),
  )
  const gap = spacing.md
  const cardHeight =
    Math.ceil(
      spacing.lg * 2 +
        typography.titleMd.lineHeight +
        spacing.xxs +
        typography.bodySm.lineHeight +
        spacing.md +
        typography.titleLg.lineHeight +
        spacing.sm +
        typography.bodySm.lineHeight,
    ) + spacing.xs

  const items = useMemo<ListItem<PocketListTypes, 'pocket'>[]>(() => {
    const visiblePockets = pockets.filter((pocket) => pocket.archived !== true)
    const cards: ListItem<PocketListTypes, 'pocket'>[] = visiblePockets.map((pocket) => {
      const isOperating = isOperatingPocket(pocket)
      const isYield = !isOperating && pocket.rateEA > 0
      const accountLabel = maskedPocketAccountRef(pocket)
      return {
        type: 'pocket',
        key: pocket.id,
        width: CARD_WIDTH + gap,
        data: {
          kind: 'pocket',
          pocketId: pocket.id,
          title: pocket.name,
          accountLabel,
          caption:
            accountLabel ??
            (showRate
              ? isOperating
                ? '0% E.A.'
                : pocket.rateEA > 0
                  ? `${ratePercentLabel(pocket.rateEA)}% E.A.`
                  : 'Sin rendimiento'
              : isOperating
                ? 'Gastos del día a día'
                : 'Ahorro'),
          balance: pocket.balance,
          // With an account label the caption shows it instead of the rate,
          // so a yielding pocket keeps its rate visible in the footer.
          footer: isOperating
            ? 'Gastos del día a día'
            : accountLabel !== undefined && showRate && pocket.rateEA > 0
              ? `${ratePercentLabel(pocket.rateEA)}% E.A.`
              : 'Saldo disponible',
          isYield,
          isLast: false,
        },
      }
    })
    cards.push({
      type: 'pocket',
      key: 'create',
      width: CARD_WIDTH,
      data: { kind: 'create', isLast: true },
    })
    return cards
  }, [gap, pockets, showRate])

  const renderers = useMemo<ListRenderers<PocketListTypes>>(
    () => ({
      pocket: ({ item }) =>
        item.data.kind === 'create' ? (
          <CreatePocketCard
            width={CARD_WIDTH}
            height={cardHeight}
            marginRight={0}
            onCreate={onCreate}
          />
        ) : (
          <PocketCard
            data={item.data}
            width={CARD_WIDTH}
            height={cardHeight}
            marginRight={gap}
            onSelect={onSelect}
          />
        ),
    }),
    [cardHeight, gap, onSelect, onCreate],
  )

  // Only a structural change (a pocket added or removed) animates; balance or theme
  // updates keep the recycled cards in place. The first render snaps to avoid
  // replaying the entrance of cards the screen is already mounting.
  const renderedKeysRef = useRef<readonly string[] | null>(null)

  useLayoutEffect(() => {
    const keys = items.map((item) => item.key)
    const previousKeys = renderedKeysRef.current
    const pocketsChanged =
      previousKeys !== null &&
      (previousKeys.length !== keys.length ||
        keys.some((key, index) => key !== previousKeys[index]))
    renderedKeysRef.current = keys
    dataSource.replaceData(items, pocketsChanged)
  }, [dataSource, items])

  return (
    <View layout={{ width: '100%', height: cardHeight }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        horizontal
        estimatedItemSize={CARD_WIDTH + gap}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        layout={{ flex: 0, flexShrink: 0, width: '100%', height: cardHeight }}
      />
    </View>
  )
}
