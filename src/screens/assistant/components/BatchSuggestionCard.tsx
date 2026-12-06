import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button } from '../../../components/ui'
import type { ChatCandidate } from '../../../domain/chat/types'
import { formatCOP } from '../../../domain/format'
import { useTheme } from '../../../theme/tokens'
import { SuggestionCard } from './SuggestionCard'

const CAROUSEL_CARD_WIDTH = 304
const CAROUSEL_HEIGHT_WITH_ACTIONS = 192
const CAROUSEL_HEIGHT_COMPACT = 148
const EDGE_FADE_WIDTH = 28
const EDGE_THRESHOLD_DP = 4
const EDGE_POLL_MS = 100

type BatchCardItem = {
  candidate: ChatCandidate
  isFirst: boolean
  isLast: boolean
}

type BatchListTypes = {
  card: BatchCardItem
}

export interface BatchSuggestionCardProps {
  candidates: readonly ChatCandidate[]
  todayISO: string
  onCommitAll: () => void
  onCommitOne: (candidate: ChatCandidate) => void
  onCommitOneOnly?: (candidate: ChatCandidate) => void
  onEditOne?: (candidate: ChatCandidate) => void
  viewRef?: RefObject<ViewRef | null>
}

/**
 * Horizontal carousel of SuggestionCards for messages that chain 2+ executable
 * movements, backed by NitroUI's native horizontal List (RecyclerView / UICollectionView),
 * with subtle conditional edge fades based on remaining scroll on each side.
 */
export function BatchSuggestionCard({
  candidates,
  todayISO,
  onCommitAll,
  onCommitOne,
  onCommitOneOnly,
  onEditOne,
  viewRef,
}: BatchSuggestionCardProps) {
  const { colors, fonts, spacing, typography } = useTheme()
  const [dataSource] = useState(() => createListDataSource<BatchListTypes>())
  const carouselRef = useRef<ViewRef | null>(null)
  const firstCardRef = useRef<ViewRef | null>(null)
  const lastCardRef = useRef<ViewRef | null>(null)
  const [edges, setEdges] = useState({ left: false, right: true })

  const totalAmount = candidates.reduce((sum, candidate) => sum + (candidate.draft.amount ?? 0), 0)
  const allSameKind = candidates.every((c) => c.draft.kind === candidates[0]?.draft.kind)
  const headerText =
    allSameKind && totalAmount > 0
      ? `${candidates.length} movimientos · ${formatCOP(totalAmount)}`
      : `${candidates.length} movimientos`
  const primaryTitle = `Registrar todos (${candidates.length})`

  const hasActions = candidates.some(
    (candidate) =>
      candidate.intent === 'create_movement' &&
      (candidate.registrationMode === 'register_and_pay' || onEditOne !== undefined),
  )
  const carouselHeight = hasActions ? CAROUSEL_HEIGHT_WITH_ACTIONS : CAROUSEL_HEIGHT_COMPACT

  const measureEdges = useCallback(() => {
    const container = carouselRef.current?.getFrameInWindow()
    if (!container || container.width <= 0) return

    const first = firstCardRef.current?.getFrameInWindow()
    const last = lastCardRef.current?.getFrameInWindow()

    // If the first/last cell is recycled off-screen (frame missing or width 0),
    // there is definitely more content in that direction.
    const canScrollLeft = !first || first.width <= 0 || first.x < container.x - EDGE_THRESHOLD_DP
    const canScrollRight =
      !last ||
      last.width <= 0 ||
      last.x + last.width > container.x + container.width + EDGE_THRESHOLD_DP

    setEdges((prev) =>
      prev.left === canScrollLeft && prev.right === canScrollRight
        ? prev
        : { left: canScrollLeft, right: canScrollRight },
    )
  }, [])

  useEffect(() => {
    measureEdges()
    const timer = setInterval(measureEdges, EDGE_POLL_MS)
    return () => clearInterval(timer)
  }, [measureEdges])

  const items = useMemo<ListItem<BatchListTypes, 'card'>[]>(
    () =>
      candidates.map((candidate, index) => {
        const isFirst = index === 0
        const isLast = index === candidates.length - 1
        return {
          type: 'card',
          key: `${candidate.id}:${candidate.label}`,
          width: isLast ? CAROUSEL_CARD_WIDTH : CAROUSEL_CARD_WIDTH + spacing.sm,
          height: carouselHeight,
          data: { candidate, isFirst, isLast },
        }
      }),
    [candidates, carouselHeight, spacing.sm],
  )

  useLayoutEffect(() => {
    dataSource.replaceData(items, false)
  }, [dataSource, items])

  const renderers = useMemo<ListRenderers<BatchListTypes>>(
    () => ({
      card: ({ item }) => {
        const { candidate, isFirst, isLast } = item.data
        return (
          <View
            ref={isFirst ? firstCardRef : isLast ? lastCardRef : undefined}
            layout={{
              width: isLast ? CAROUSEL_CARD_WIDTH : CAROUSEL_CARD_WIDTH + spacing.sm,
              paddingRight: isLast ? 0 : spacing.sm,
              justifyContent: 'center',
            }}
          >
            <SuggestionCard
              candidate={candidate}
              todayISO={todayISO}
              canCommit
              onCommit={() => onCommitOne(candidate)}
              onCommitOnly={
                candidate.intent === 'create_movement' && onCommitOneOnly
                  ? () => onCommitOneOnly(candidate)
                  : undefined
              }
              onEdit={
                candidate.intent === 'create_movement' && onEditOne
                  ? () => onEditOne(candidate)
                  : undefined
              }
            />
          </View>
        )
      },
    }),
    [onCommitOne, onCommitOneOnly, onEditOne, spacing.sm, todayISO],
  )

  return (
    <View ref={viewRef} layout={{ gap: spacing.xs }}>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <Text
          color={colors.onSurfaceVariant}
          font={fonts.tabularRegular}
          fontSize={typography.labelMd.fontSize}
          lineHeight={typography.labelMd.lineHeight}
          fontWeight={typography.labelMd.fontWeight}
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {headerText}
        </Text>
        <Button
          variant="primary"
          size="sm"
          title={primaryTitle}
          accessibilityLabel={primaryTitle}
          onPress={onCommitAll}
        />
      </View>

      <View
        ref={carouselRef}
        layout={{ width: '100%', height: carouselHeight, position: 'relative' }}
      >
        <List
          dataSource={dataSource}
          renderers={renderers}
          horizontal
          estimatedItemSize={CAROUSEL_CARD_WIDTH}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          layout={{ flex: 0, flexShrink: 0, width: '100%', height: carouselHeight }}
        />

        {edges.left ? (
          <View
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              width: EDGE_FADE_WIDTH,
            }}
            style={{
              background: {
                type: 'linear-gradient',
                colors: [`${colors.background}E6`, `${colors.background}00`],
                start: { x: 0, y: 0.5 },
                end: { x: 1, y: 0.5 },
              },
            }}
          />
        ) : null}

        {edges.right ? (
          <View
            isUserInteractionEnabled={false}
            layout={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              right: 0,
              width: EDGE_FADE_WIDTH,
            }}
            style={{
              background: {
                type: 'linear-gradient',
                colors: [`${colors.background}00`, `${colors.background}E6`],
                start: { x: 0, y: 0.5 },
                end: { x: 1, y: 0.5 },
              },
            }}
          />
        ) : null}
      </View>
    </View>
  )
}
