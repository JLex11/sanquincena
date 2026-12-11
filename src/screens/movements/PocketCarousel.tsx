import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { Card } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP } from '../../domain/format'
import { isOperatingPocket, maskedPocketAccountRef } from '../../domain/pockets'
import type { Pocket, PocketId } from '../../domain/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

const CARD_WIDTH = 272
/** Decorative circle at the panel footer; the whole card stays the press target. */
const CIRCLE_SIZE = 28
/** Pill inner padding, like Badge sm: control geometry, not layout spacing. */
const PILL_VERTICAL_PADDING = 3
/** Hairline frame between the full-bleed panel and the outer card border. */
const PANEL_EDGE_INSET = 1

export interface PocketCarouselProps {
  pockets: readonly Pocket[]
  onSelect: (pocketId: PocketId) => void
  onCreate: () => void
  /** Simple mode hides rates and calls the balance what it is. */
  showRate?: boolean
}

type PocketTone = 'operating' | 'neutral'

interface PocketCardData {
  kind: 'pocket'
  pocketId: PocketId
  title: string
  headerLabel: string
  headerIcon: IconName
  pillLabel?: string
  /** Masked account reference shown under the title (advanced mode only). */
  accountLabel?: string
  balance: number
  footer: string
  tone: PocketTone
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

/**
 * Outline pill on the header strip: the pocket rate in advanced mode (or the
 * masked account reference in simple mode, where rates stay hidden).
 */
function RatePill({ label }: { label: string }) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        ...hairlineBorderLayout(1),
        paddingHorizontal: spacing.sm,
        paddingVertical: PILL_VERTICAL_PADDING,
      }}
      style={{
        background: 'transparent',
        cornerRadius: radii.full,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      <Text
        color={colors.onSurfaceVariant}
        font={label.includes('%') ? fonts.tabularBold : undefined}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  )
}

function CardHeader({
  icon,
  label,
  pillLabel,
}: {
  icon: IconName
  label: string
  pillLabel?: string
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingHorizontal: spacing.md,
      }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
        <Icon
          name={icon}
          layout={{ width: 16, height: 16 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
        <Text
          color={colors.onSurface}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
      {pillLabel !== undefined ? <RatePill label={pillLabel} /> : null}
    </View>
  )
}

/**
 * Folder-style inner panel, full-bleed: its sides and bottom meet the outer
 * card edges, so it shares the card radius; its content keeps its own inset.
 */
function PocketPanel({ background, children }: { background: string; children: ReactNode }) {
  const { radii, spacing } = useTheme()
  return (
    <View
      layout={{
        flex: 1,
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.lg,
        justifyContent: 'space-between',
      }}
      style={{ background, cornerRadius: radii.lg }}
    >
      {children}
    </View>
  )
}

/** Visual affordance only: never a press target of its own. */
function PanelCircle({ icon, tint }: { icon: IconName; tint: string }) {
  const { colors, radii } = useTheme()
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{
        ...hairlineBorderLayout(1),
        width: CIRCLE_SIZE,
        height: CIRCLE_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      style={{ cornerRadius: radii.full, ...hairlineBorderStyle(colors, tint) }}
    >
      <Icon name={icon} layout={{ width: 14, height: 14 }} style={{ tintColor: tint }} />
    </View>
  )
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
  // A negative balance is a real warning state: it overrides the tonal panel.
  const isNegative = data.balance < 0
  const panelBackground = isNegative
    ? colors.errorContainer
    : data.tone === 'operating'
      ? colors.primaryContainer
      : colors.surfaceContainerLow
  const panelText = isNegative
    ? colors.onErrorContainer
    : data.tone === 'operating'
      ? colors.onPrimaryContainer
      : colors.onSurface
  const panelMeta = isNegative
    ? colors.onErrorContainer
    : data.tone === 'operating'
      ? colors.onPrimaryContainer
      : colors.onSurfaceVariant

  const accessibilityLabel = [
    `Bolsillo ${data.title}`,
    formatCOP(data.balance),
    data.headerLabel,
    data.pillLabel,
    data.accountLabel,
    data.footer,
  ]
    .filter(Boolean)
    .join('. ')

  useAccessibility(
    cardRef,
    `${accessibilityLabel}. Configurar bolsillo.`,
    'button',
    true,
    false,
    () => onSelect(data.pocketId),
  )

  return (
    <Card
      variant="surface"
      padding={PANEL_EDGE_INSET}
      onPress={() => onSelect(data.pocketId)}
      viewRef={cardRef}
      layout={{ width, height, marginRight, gap: spacing.sm, paddingTop: spacing.md }}
    >
      <CardHeader icon={data.headerIcon} label={data.headerLabel} pillLabel={data.pillLabel} />

      <PocketPanel background={panelBackground}>
        <View layout={{ gap: spacing.xxs }}>
          <Text
            color={panelText}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
            numberOfLines={1}
          >
            {data.title}
          </Text>
          {data.accountLabel !== undefined ? (
            <Text
              color={panelMeta}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
            >
              {data.accountLabel}
            </Text>
          ) : null}
        </View>

        <Text
          color={panelText}
          font={fonts.tabularBold}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(data.balance)}
        </Text>

        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
          }}
        >
          <Text
            color={panelMeta}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {data.footer}
          </Text>
          <PanelCircle icon="arrow" tint={panelMeta} />
        </View>
      </PocketPanel>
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
  const { colors, fonts, spacing, typography } = useTheme()
  const cardRef = useRef<ViewRef | null>(null)

  useAccessibility(cardRef, 'Nuevo bolsillo. Crear bolsillo', 'button', true, false, onCreate)

  return (
    <Card
      variant="surface"
      padding={PANEL_EDGE_INSET}
      onPress={onCreate}
      viewRef={cardRef}
      layout={{ width, height, marginRight, gap: spacing.sm, paddingTop: spacing.md }}
    >
      <CardHeader icon="plus" label="Nuevo" />

      <PocketPanel background={colors.surfaceContainerLow}>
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
          font={fonts.tabularBold}
          fontSize={typography.headlineLg.fontSize}
          lineHeight={typography.headlineLg.lineHeight}
          numberOfLines={1}
        >
          +
        </Text>

        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            Toca para empezar
          </Text>
          <PanelCircle icon="plus" tint={colors.onSurfaceVariant} />
        </View>
      </PocketPanel>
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
    oldItem.headerLabel === newItem.headerLabel &&
    oldItem.headerIcon === newItem.headerIcon &&
    oldItem.pillLabel === newItem.pillLabel &&
    oldItem.accountLabel === newItem.accountLabel &&
    oldItem.balance === newItem.balance &&
    oldItem.footer === newItem.footer &&
    oldItem.tone === newItem.tone &&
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
  // Budget for the tallest card: the account line under the title is always
  // reserved (advanced mode), so every card shares one height and the panel
  // just spreads the slack when a pocket has no masked reference. The header
  // is as tall as its pill; the footer row, as tall as its circle. Only the
  // outer top padding plus the 1px edge inset count: the panel bleeds to
  // the sides and bottom.
  const headerHeight = Math.max(
    typography.labelSm.lineHeight + PILL_VERTICAL_PADDING * 2 + 2,
    typography.labelMd.lineHeight,
  )
  const footerHeight = Math.max(CIRCLE_SIZE, typography.bodySm.lineHeight)
  const cardHeight =
    Math.ceil(
      PANEL_EDGE_INSET +
        spacing.md +
        headerHeight +
        spacing.sm +
        spacing.md * 2 +
        typography.titleMd.lineHeight +
        spacing.xxs +
        typography.bodySm.lineHeight +
        spacing.sm +
        typography.headlineLg.lineHeight +
        spacing.sm +
        footerHeight,
    ) + spacing.xs

  const items = useMemo<ListItem<PocketListTypes, 'pocket'>[]>(() => {
    const visiblePockets = pockets.filter((pocket) => pocket.archived !== true)
    const cards: ListItem<PocketListTypes, 'pocket'>[] = visiblePockets.map((pocket) => {
      const isOperating = isOperatingPocket(pocket)
      const accountLabel = maskedPocketAccountRef(pocket)
      const rateLabel = isOperating
        ? '0% E.A.'
        : pocket.rateEA > 0
          ? `${ratePercentLabel(pocket.rateEA)}% E.A.`
          : 'Sin rendimiento'
      return {
        type: 'pocket',
        key: pocket.id,
        width: CARD_WIDTH + gap,
        data: {
          kind: 'pocket',
          pocketId: pocket.id,
          title: pocket.name,
          headerLabel: isOperating ? 'Uso diario' : 'Personal',
          headerIcon: isOperating ? 'wallet' : 'user',
          // Advanced mode puts the rate on the pill and the masked reference
          // under the title; simple mode hides rates, so the pill carries the
          // reference instead and the panel keeps no extra line.
          pillLabel: showRate ? rateLabel : accountLabel,
          accountLabel: showRate ? accountLabel : undefined,
          balance: pocket.balance,
          footer: isOperating ? 'Gastos del día a día' : 'Saldo disponible',
          tone: isOperating ? 'operating' : 'neutral',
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

  // A little breathing room inside the scroll area: cards never sit flush
  // against the viewport edges (or the section gaps around them), and the
  // padded strip above/below each card is still part of the carousel, so a
  // swipe starting right at a card edge keeps scrolling it instead of
  // falling through to whatever gesture owns the gaps. The container grows
  // by the vertical padding so the cards keep their full height.
  const carouselPadding = spacing.sm
  const carouselHeight = cardHeight + carouselPadding * 2

  return (
    <View layout={{ width: '100%', height: carouselHeight }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        horizontal
        estimatedItemSize={CARD_WIDTH + gap}
        contentPadding={{
          top: carouselPadding,
          bottom: carouselPadding,
          left: carouselPadding,
          right: carouselPadding,
        }}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        layout={{ flex: 0, flexShrink: 0, width: '100%', height: carouselHeight }}
      />
    </View>
  )
}
