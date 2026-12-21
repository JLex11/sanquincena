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
import type { PocketAvailability } from '../../domain/safeToSpend'
import type { Pocket, PocketId } from '../../domain/types'
import { usePocketAvailability } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { pocketCardTitle } from './pocketCardTitle'
import { pocketColor } from './pocketColor'
import { carouselIndexAt } from './pocketDistributionModel'
import { pocketAmountStyle, pocketAmountWidth, pocketCardWidth } from './pocketSizing'

export interface PocketCarouselProps {
  focus?: { id: PocketId }
  selectedId?: PocketId
  onFocus?: (id: PocketId | undefined) => void
  panelWidth?: number
  pockets: readonly Pocket[]
  onSelect: (pocketId: PocketId) => void
  /** Simple mode hides rates and calls the balance what it is. */
  showRate?: boolean
}

type PocketListTypes = {
  pocket: {
    pocket: Pocket
    title: string
    showRate: boolean
    width: number
    height: number
    impact?: string
    selected: boolean
    color: string
  }
}

function pocketImpactLabel(row: PocketAvailability | undefined) {
  if (!row) return undefined
  if (row.goalReserved > 0)
    return row.committed ? `Meta ${formatCOP(row.goalReserved)}` : 'Para tu meta'
  if (row.committed > 0) return `Tras pagos ${formatCOP(row.remaining)}`
  if (row.balance < 0) return 'Saldo negativo'
  return undefined
}

function PocketCard({
  pocket,
  title,
  impact,
  selected,
  color,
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
  const tint = negative || operating ? foreground : color
  const icon: IconName = operating ? 'wallet' : 'piggyBank'
  const amount = formatCOP(pocket.balance)
  const rate =
    showRate && !operating && pocket.rateEA > 0
      ? `${Number((pocket.rateEA * 100).toFixed(2))}% E.A.`
      : undefined
  const hasQr = Boolean(pocket.qrFileName)
  const detailText = impact ?? [rate, maskedPocketAccountRef(pocket)].filter(Boolean).join(' · ')
  const detail = [detailText, hasQr ? 'QR' : undefined].filter(Boolean).join(' · ')
  const label = [
    pocket.name,
    amount,
    selected && 'Seleccionado',
    operating ? 'Uso diario' : 'Personal',
    detailText,
    hasQr ? 'Tiene QR para recibir' : undefined,
    'Ver bolsillo',
  ]
    .filter(Boolean)
    .join('. ')
  const amountText = (
    <Text
      {...pocketAmountStyle(amount, width - spacing.md * 2, [
        typography.headlineMd,
        typography.titleLg,
        typography.titleMd,
        typography.bodySm,
      ])}
      font={fonts.tabularBold}
      color={foreground}
      numberOfLines={1}
    >
      {amount}
    </Text>
  )

  return (
    <Card
      padding={selected ? spacing.md - spacing.xxs : spacing.md}
      onPress={() => onSelect(pocket.id)}
      accessibilityLabel={label}
      layout={{
        width,
        height,
        marginRight: spacing.md,
        justifyContent: 'space-between',
        borderWidth: selected ? spacing.xxs : 0,
      }}
      style={{ background, borderColor: operating ? colors.onPrimaryContainer : color }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Icon
          name={selected ? 'checkCircle' : icon}
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: tint }}
        />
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
  focus,
  selectedId,
  onFocus,
  panelWidth,
  pockets,
  onSelect,
  showRate = true,
}: PocketCarouselProps) {
  const { spacing, typography, fontScale, colors } = useTheme()
  const availability = usePocketAvailability()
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
  const viewport = (panelWidth ?? width) - (spacing.lg + spacing.xs) * 2
  const visiblePockets = useMemo(
    () => pockets.filter((pocket) => pocket.archived !== true),
    [pockets],
  )
  const cards = useMemo(
    () =>
      visiblePockets.map((pocket) => ({
        pocket,
        impact: pocketImpactLabel(availability.get(pocket.id)),
      })),
    [availability, visiblePockets],
  )
  const minimum = cards.reduce(
    (min, { pocket, impact }) =>
      Math.max(
        min,
        pocketAmountWidth(formatCOP(pocket.balance), typography.bodySm.fontSize) + spacing.md * 2,
        pocketAmountWidth(impact ?? '', typography.bodySm.fontSize) + spacing.md * 2,
      ),
    Math.ceil(152 * fontScale),
  )
  const cardWidth = pocketCardWidth(viewport, visiblePockets.length, gap, minimum)
  const lastOffset = useRef(0)
  // Sticky selection during the pan: centring a spent pocket would otherwise
  // dispatch `undefined` and pivot the hero to the total several times in one
  // gesture, so the last positive pocket stays selected (the List exposes no
  // settle event to resolve the resting index afterwards).
  const lastPositiveFocus = useRef<PocketId | undefined>(undefined)
  const stride = cardWidth + gap
  const scrollToPocket = (offset: number) => {
    if (!onFocus || Math.abs(offset - lastOffset.current) < 1) return
    lastOffset.current = offset
    const index = carouselIndexAt(offset, viewport, stride, visiblePockets.length)
    if (index === null) return
    const pocket = visiblePockets[index]!
    if (pocket.balance > 0) {
      lastPositiveFocus.current = pocket.id
      onFocus(pocket.id)
      return
    }
    const sticky = lastPositiveFocus.current
    onFocus(
      sticky !== undefined && visiblePockets.some((candidate) => candidate.id === sticky)
        ? sticky
        : undefined,
    )
  }
  const items = useMemo<ListItem<PocketListTypes, 'pocket'>[]>(() => {
    return cards.map(({ pocket, impact }) => ({
      type: 'pocket' as const,
      key: pocket.id,
      width: cardWidth + gap,
      data: {
        pocket,
        impact,
        title: pocketCardTitle(pocket, visiblePockets),
        selected: pocket.id === selectedId,
        color: pocketColor(colors, pockets, pocket.id),
        showRate,
        width: cardWidth,
        height: cardHeight,
      },
    }))
  }, [cardHeight, cardWidth, gap, visiblePockets, showRate, cards, selectedId, colors, pockets])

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
          a.impact === b.impact &&
          a.title === b.title &&
          a.selected === b.selected &&
          a.color === b.color &&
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
      anchorItem={focus ? { type: 'pocket', key: focus.id, alignment: 0.5 } : undefined}
      dataSource={dataSource}
      onScroll={(event) => scrollToPocket(event.contentOffset.x)}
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
