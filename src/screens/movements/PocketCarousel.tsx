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
  /** Simple mode hides rates and calls the balance what it is. */
  showRate?: boolean
}

type PocketListTypes = {
  pocket: { pocket: Pocket; title: string; showRate: boolean; width: number; height: number }
}

function PocketCard({
  pocket,
  title,
  showRate,
  width,
  height,
  onSelect,
}: PocketListTypes['pocket'] & Pick<PocketCarouselProps, 'onSelect'>) {
  const { colors, fonts, spacing, typography } = useTheme()
  const operating = isOperatingPocket(pocket)
  const negative = pocket.balance < 0
  const background = negative ? colors.errorContainer : operating ? colors.primary : colors.surface
  const foreground = negative
    ? colors.onErrorContainer
    : operating
      ? colors.onPrimary
      : colors.onSurface
  const tint = negative || operating ? foreground : colors.primary
  const icon: IconName = operating ? 'wallet' : 'piggyBank'
  const amount = formatCOP(pocket.balance)
  const rate =
    showRate && !operating && pocket.rateEA > 0
      ? `${Number((pocket.rateEA * 100).toFixed(2))}% E.A.`
      : undefined
  const detail = [rate, maskedPocketAccountRef(pocket)].filter(Boolean).join(' · ')
  const label = [
    pocket.name,
    amount,
    operating ? 'Uso diario' : 'Personal',
    detail,
    'Configurar bolsillo',
  ]
    .filter(Boolean)
    .join('. ')
  const amountText = (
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
  )

  return (
    <Card
      padding={spacing.md}
      onPress={() => onSelect(pocket.id)}
      accessibilityLabel={label}
      layout={{
        width,
        height,
        marginRight: spacing.md,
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
      ) : (
        amountText
      )}
    </Card>
  )
}

export function PocketCarousel({
  panelWidth,
  pockets,
  onSelect,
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
    return visiblePockets.map((pocket) => ({
      type: 'pocket' as const,
      key: pocket.id,
      width: cardWidth + gap,
      data: {
        pocket,
        title: pocketCardTitle(pocket, visiblePockets),
        showRate,
        width: cardWidth,
        height: cardHeight,
      },
    }))
  }, [cardHeight, cardWidth, gap, pockets, showRate])

  const renderers = useMemo<ListRenderers<PocketListTypes>>(
    () => ({
      pocket: ({ item }) => <PocketCard {...item.data} onSelect={onSelect} />,
    }),
    [onSelect],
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
