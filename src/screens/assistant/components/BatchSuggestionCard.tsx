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
import {
  amountScaleVariantAmounts,
  applyAmountVariantSelections,
  candidateIdentity,
  carouselEdges,
  hasDuplicateWarning,
} from './chatLayout'
import type { MovementCardPocketsInput } from './movementCard'
import { SuggestionCard } from './SuggestionCard'

const CAROUSEL_CARD_WIDTH = 304
// Base heights at fontScale 1 for the compact preview cards; scaled by the
// system font scale below so the two-line meta, assumption key and the anomaly
// action row are never clipped at larger text.
const CAROUSEL_HEIGHT_COMPACT = 134
const CAROUSEL_HEIGHT_ACTION_ROW = 48
const CAROUSEL_HEIGHT_WARNING_ROW = 30
// Unscaled slack: card padding and the 44dp buttons do not shrink with
// fontScale, so a purely proportional height can miss by a few dp below 1.
const CAROUSEL_HEIGHT_SLACK = 8

/**
 * Carousel track height for a batch. The track
 * reserves a row for every anomaly action a cell can grow on its own —
 * ambiguous-amount chips, the armed duplicate confirmation and
 * «Solo registrar» can each appear per candidate — plus the warning pill.
 */
export function batchCarouselHeight(
  candidates: readonly ChatCandidate[],
  fontScale: number,
  hasCommitOnlyAction: boolean,
): number {
  let actionRows = 0
  let needsWarningRow = false
  for (const candidate of candidates) {
    const registerOnly =
      hasCommitOnlyAction &&
      candidate.intent === 'create_movement' &&
      candidate.registrationMode === 'register_and_pay'
    const amountChips = amountScaleVariantAmounts(candidate.draft).length > 1
    const duplicate = hasDuplicateWarning(candidate)
    const rows = Number(registerOnly) + Number(amountChips) + Number(duplicate)
    actionRows = Math.max(actionRows, rows)
    if (candidate.intent === 'create_movement' && candidate.warning !== undefined) {
      needsWarningRow = true
    }
  }
  const baseHeight =
    CAROUSEL_HEIGHT_COMPACT +
    (actionRows > 0 ? 9 + actionRows * CAROUSEL_HEIGHT_ACTION_ROW : 0) +
    (candidates.some((item) => item.draft.ambiguousAmount) ? 18 : 0) +
    (needsWarningRow ? CAROUSEL_HEIGHT_WARNING_ROW : 0)
  return Math.ceil(baseHeight * Math.max(1, fontScale)) + CAROUSEL_HEIGHT_SLACK
}
const EDGE_FADE_WIDTH = 28
const EDGE_THRESHOLD_DP = 4
const EDGE_MEASURE_ATTEMPTS = 10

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
  /** Receives the candidates with each card's amount-scale pick applied. */
  onCommitAll: (candidates: readonly ChatCandidate[]) => void
  onCommitOne: (candidate: ChatCandidate) => void
  onCommitOneOnly?: (candidate: ChatCandidate) => void
  /** Reports a chip pick to the session so the send arrow honours it too. */
  onPickAmount?: (candidate: ChatCandidate, amount: number) => void
  viewRef?: RefObject<ViewRef | null>
  pockets?: MovementCardPocketsInput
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
  onPickAmount,
  viewRef,
  pockets,
}: BatchSuggestionCardProps) {
  const { colors, fontScale, fonts, spacing, typography } = useTheme()
  const [dataSource] = useState(() => createListDataSource<BatchListTypes>())
  const carouselRef = useRef<ViewRef | null>(null)
  const firstCardRef = useRef<ViewRef | null>(null)
  const lastCardRef = useRef<ViewRef | null>(null)
  const [edges, setEdges] = useState({ left: false, right: true })
  // Per-card amount-scale picks live here so «Registrar todos» and the header
  // total commit exactly what each card shows. A new batch (different
  // candidate ids) starts from the parser's preferred scales again.
  const [amountSelections, setAmountSelections] = useState<Record<string, number>>({})
  const batchKey = candidates.map(candidateIdentity).join('|')
  const prevBatchKeyRef = useRef(batchKey)
  useEffect(() => {
    if (prevBatchKeyRef.current === batchKey) return
    prevBatchKeyRef.current = batchKey
    setAmountSelections({})
  }, [batchKey])
  const effectiveCandidates = useMemo(
    () =>
      applyAmountVariantSelections(candidates, amountSelections).map((candidate) =>
        amountSelections[candidate.id] !== undefined
          ? { ...candidate, draft: { ...candidate.draft, ambiguousAmount: false } }
          : candidate,
      ),
    [candidates, amountSelections],
  )

  const totalAmount = effectiveCandidates.reduce(
    (sum, candidate) => sum + (candidate.draft.amount ?? 0),
    0,
  )
  const allSameKind = candidates.every((c) => c.draft.kind === candidates[0]?.draft.kind)
  const headerText =
    allSameKind && totalAmount > 0
      ? `${candidates.length} movimientos · ${formatCOP(totalAmount)}`
      : `${candidates.length} movimientos`
  const primaryTitle = `Registrar todos (${candidates.length})`

  const carouselHeight = batchCarouselHeight(candidates, fontScale, onCommitOneOnly !== undefined)

  // NitroUI's List exposes no scroll or layout event, so the edge fades are
  // measured once when the carousel lays out (retrying a few frames until the
  // first/last cells report frames) instead of polling while mounted.
  const measureEdges = useCallback((): boolean => {
    const container = carouselRef.current?.getFrameInWindow()
    if (!container || container.width <= 0) return false
    const first = firstCardRef.current?.getFrameInWindow()
    const last = lastCardRef.current?.getFrameInWindow()
    if (!first || first.width <= 0 || !last || last.width <= 0) return false
    const next = carouselEdges(container, first, last, EDGE_THRESHOLD_DP)
    setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next))
    return true
  }, [])

  const measureKey = `${batchKey}:${carouselHeight}`
  const prevMeasureKeyRef = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const changed = prevMeasureKeyRef.current !== measureKey
    prevMeasureKeyRef.current = measureKey
    if (!changed) return
    let cancelled = false
    let frameId = 0
    let attempts = 0
    const attempt = () => {
      if (cancelled) return
      attempts += 1
      if (measureEdges() || attempts >= EDGE_MEASURE_ATTEMPTS) return
      frameId = requestAnimationFrame(attempt)
    }
    frameId = requestAnimationFrame(attempt)
    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
    }
  }, [measureEdges, measureKey])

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
              pockets={pockets}
              selectedAmount={amountSelections[candidate.id]}
              onSelectedAmountChange={(amount) => {
                setAmountSelections((prev) => ({ ...prev, [candidate.id]: amount }))
                onPickAmount?.(candidate, amount)
              }}
              onCommit={(variant) => onCommitOne(variant ?? candidate)}
              onCommitOnly={
                candidate.intent === 'create_movement' && onCommitOneOnly
                  ? (variant) => onCommitOneOnly(variant ?? candidate)
                  : undefined
              }
            />
          </View>
        )
      },
    }),
    [amountSelections, onCommitOne, onCommitOneOnly, onPickAmount, pockets, spacing.sm, todayISO],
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
          onPress={() => onCommitAll(effectiveCandidates)}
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
                colors: [`${colors.backgroundFade}E6`, `${colors.backgroundFade}00`],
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
                colors: [`${colors.backgroundFade}00`, `${colors.backgroundFade}E6`],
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
