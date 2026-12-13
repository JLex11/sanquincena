import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  useRootContext,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Card } from '../../components/ui'
import { pocketCardHeight } from '../../components/ui/sidebarGesture'
import { formatCOP } from '../../domain/format'
import { isOperatingPocket, maskedPocketAccountRef } from '../../domain/pockets'
import type { Pocket, PocketId } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import { pocketCardTitle } from './pocketCardTitle'

export interface PocketCarouselProps {
  panelWidth?: number
  pockets: readonly Pocket[]
  onSelect: (pocketId: PocketId) => void
  onCreate: () => void
  /** Simple mode hides rates and calls the balance what it is. */
  showRate?: boolean
}

type PocketListTypes = {
  pocket: { pocket: Pocket | null; title: string; showRate: boolean; width: number; height: number }
}

function PocketCard({
  pocket,
  title,
  showRate,
  width,
  height,
  onSelect,
  onCreate,
}: PocketListTypes['pocket'] & Pick<PocketCarouselProps, 'onSelect' | 'onCreate'>) {
  const { colors, fonts, spacing, typography } = useTheme()
  const operating = pocket && isOperatingPocket(pocket)
  const negative = pocket && pocket.balance < 0
  const background = negative ? colors.errorContainer : operating ? colors.primary : colors.surface
  const foreground = negative
    ? colors.onErrorContainer
    : operating
      ? colors.onPrimary
      : colors.onSurface
  const tint = negative || operating ? foreground : colors.primary
  const icon: IconName = !pocket ? 'plus' : operating ? 'wallet' : 'piggyBank'
  const amount = pocket ? formatCOP(pocket.balance) : ''
  const rate =
    showRate && pocket
      ? `${Number(((operating ? 0 : pocket.rateEA) * 100).toFixed(2))}% E.A.`
      : undefined
  const detail = [rate, pocket && maskedPocketAccountRef(pocket)].filter(Boolean).join(' · ')
  const label = pocket
    ? [pocket.name, amount, operating ? 'Uso diario' : 'Personal', detail, 'Configurar bolsillo']
        .filter(Boolean)
        .join('. ')
    : 'Nuevo bolsillo. Crear bolsillo'
  const amountText = pocket ? (
    <Text
      {...(amount.length > 15
        ? typography.bodySm
        : amount.length > 12
          ? typography.titleMd
          : typography.headlineMd)}
      font={fonts.tabularBold}
      color={foreground}
      numberOfLines={1}
    >
      {amount}
    </Text>
  ) : null

  return (
    <Card
      padding={spacing.md}
      onPress={pocket ? () => onSelect(pocket.id) : onCreate}
      accessibilityLabel={label}
      layout={{
        width,
        height,
        marginRight: pocket ? spacing.md : 0,
        justifyContent: 'space-between',
        borderWidth: 0,
      }}
      style={{ background }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Icon name={icon} layout={{ width: 18, height: 18 }} style={{ tintColor: tint }} />
        <Text {...typography.titleMd} layout={{ flex: 1 }} color={foreground} numberOfLines={2}>
          {title}
        </Text>
        <Icon name="arrow" layout={{ width: 14, height: 14 }} style={{ tintColor: tint }} />
      </View>
      {detail ? (
        <View layout={{ gap: spacing.xxs }}>
          {amountText}
          <Text
            {...typography.bodySm}
            color={negative || operating ? foreground : colors.onSurfaceVariant}
            numberOfLines={1}
          >
            {detail}
          </Text>
        </View>
      ) : pocket ? (
        amountText
      ) : (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          Separa tu dinero por objetivo
        </Text>
      )}
    </Card>
  )
}

export function PocketCarousel({
  panelWidth,
  pockets,
  onSelect,
  onCreate,
  showRate = true,
}: PocketCarouselProps) {
  const { spacing, typography, fontScale } = useTheme()
  const root = useRootContext()
  const [width, setWidth] = useState(() => root.view.getFrame().width)
  useEffect(() => {
    if (panelWidth !== undefined) return
    setWidth(root.view.getFrame().width)
    const listener = root.addOnSizeChangedListener((size) => setWidth(size.width))
    return () => listener.remove()
  }, [root, panelWidth])
  const gap = spacing.md
  const cardHeight = pocketCardHeight(typography, spacing)
  const cardWidth = Math.max(
    Math.ceil(168 * fontScale),
    Math.min(240, Math.floor(((panelWidth ?? width) - gap) / 2) - spacing.lg - spacing.xs),
  )
  const items = useMemo<ListItem<PocketListTypes, 'pocket'>[]>(() => {
    const visiblePockets = pockets.filter((pocket) => pocket.archived !== true)
    return [...visiblePockets, null].map((pocket) => ({
      type: 'pocket' as const,
      key: pocket?.id ?? 'create',
      width: pocket ? cardWidth + gap : cardWidth,
      data: {
        pocket,
        title: pocket ? pocketCardTitle(pocket, visiblePockets) : 'Nuevo bolsillo',
        showRate,
        width: cardWidth,
        height: cardHeight,
      },
    }))
  }, [cardHeight, cardWidth, gap, pockets, showRate])

  const renderers = useMemo<ListRenderers<PocketListTypes>>(
    () => ({
      pocket: ({ item }) => <PocketCard {...item.data} onSelect={onSelect} onCreate={onCreate} />,
    }),
    [onSelect, onCreate],
  )

  // Only a structural change (a pocket added or removed) animates; balance or theme
  // updates keep the recycled cards in place. The first render snaps to avoid
  // replaying the entrance of cards the screen is already mounting.
  const [dataSource] = useState(() => {
    const source = createListDataSource<PocketListTypes>({
      isContentEqualByType: {
        pocket: ({ data: a }, { data: b }) =>
          a.pocket === b.pocket &&
          a.title === b.title &&
          a.showRate === b.showRate &&
          a.width === b.width &&
          a.height === b.height,
      },
    })
    source.replaceData(items)
    return source
  })
  const renderedItems = useRef(items)

  useLayoutEffect(() => {
    const previous = renderedItems.current
    if (previous === items) return
    const pocketsChanged =
      previous.length !== items.length ||
      items.some((item, index) => item.key !== previous[index]?.key)
    renderedItems.current = items
    dataSource.replaceData(items, pocketsChanged)
  }, [dataSource, items])

  // A little breathing room inside the scroll area: cards never sit flush
  // against the viewport edges (or the section gaps around them), and the
  // padded strip above/below each card is still part of the carousel, so a
  // swipe starting right at a card edge keeps scrolling it instead of
  // falling through to whatever gesture owns the gaps. The container grows
  // by the vertical padding so the cards keep their full height.
  const carouselPadding = spacing.sm
  const carouselHeight = cardHeight + carouselPadding * 2

  return (
    <List
      dataSource={dataSource}
      renderers={renderers}
      horizontal
      estimatedItemSize={cardWidth + gap}
      contentPadding={{
        top: carouselPadding,
        bottom: carouselPadding,
        left: 0,
        right: 0,
      }}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      layout={{ flex: 0, flexShrink: 0, width: '100%', height: carouselHeight }}
    />
  )
}
