import { Platform } from 'nitro-ui-core'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  createListDataSource,
  List,
  type ListDataSource,
  type ListItem,
  type ListRenderers,
  type RefreshControl,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import {
  memo,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  Button,
  Card,
  EnteringView,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  useAppKeyboardInset,
  useScrollingHeader,
} from '../../components/ui'
import { useAdaptiveContentInsets, useAdaptiveLayout } from '../../components/ui/Adaptive'
import {
  MagdalenaChatHeader,
  useMagdalenaEnabled,
  useMagdalenaTravelEnd,
} from '../../components/ui/Magdalena'
import { createChatWarmup } from '../../domain/chat/interpret'
import type {
  AnswerEvent,
  AnswerReceivableRow,
  QueryReferenceKind,
  QuerySpec,
} from '../../domain/chat/query/types'
import type { ChatHistoryEntry } from '../../domain/chat/session'
import type {
  ChatCandidate,
  ChatHandoff,
  ChatIntent,
  ChatSlot,
  MovementDraft,
} from '../../domain/chat/types'
import { shouldCloudFallback } from '../../domain/cloudAssistant'
import { activePockets, OPERATING_POCKET_ID } from '../../domain/pockets'
import type { Debt, PocketId } from '../../domain/types'
import { hapticImpact, hapticSelection } from '../../native/haptics'
import { assistantStarters } from '../../navigation/assistantStarters'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  AssistantStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useScreenFocused } from '../../navigation/useScreenFocused'
import { afterFirstPaint } from '../../state/afterFirstPaint'
import { useCloudAssistant } from '../../state/CloudAssistantStore'
import { useChatGeneration } from '../../state/chatHistory'
import {
  useCommitments,
  useFinancialState,
  usePayCycle,
  useReminderPlan,
  useSafeToSpend,
  useStateRevision,
  useTodayISO,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useLocalModel } from '../../state/LocalModelStore'
import { useProfileRegistry } from '../../state/ProfileStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'
import {
  type AssistantActionBindings,
  createAssistantNavigationBindings,
} from './catalog/actionBindings'
import { openHandoffForm } from './catalog/handoffNavigation'
import { createAssistantNavigationAdapter } from './catalog/navigationAdapter'
import { answerCardHandlers, answerLinkNodes } from './catalog/sessionPolicy'
import { AnswerActionLinks } from './catalog/views'
import {
  type ClarifyChipOption,
  clarifySlotPlaceholder,
  unavailableIntentCopy,
} from './chatSessionCopy'
import { AnswerCard } from './components/answer'
import { AnswerTransition } from './components/answer/AnswerTransition'
import { AnswerPulseContext } from './components/answer/MetricAnswer'
import { BankMessageCard } from './components/BankMessageCard'
import { BatchSuggestionCard } from './components/BatchSuggestionCard'
import { ChatComposer } from './components/ChatComposer'
import { ChatHeader } from './components/ChatHeader'
import { ChatHistoryDivider, historyDividerLabel } from './components/ChatHistoryDivider'
import { ClarifyCard } from './components/ClarifyCard'
import { ConversationHistoryPanel } from './components/ConversationHistorySheet'
import {
  buildContextChips,
  CHAT_BUTTON_SIZE,
  type ChatCardFlight,
  type ContextChip,
  conversationAnchor,
  conversationGeometry,
  conversationTail,
  findNewSavedRule,
  introColumns,
  showHistoryPanel,
} from './components/chatLayout'
import { HandoffCard } from './components/HandoffCard'
import { IntroCard } from './components/IntroCard'
import { LiveAnswerPreview } from './components/LiveAnswerPreview'
import { NoteCard } from './components/NoteCard'
import { ReceiptCard } from './components/ReceiptCard'
import { ReceiptStackCard } from './components/ReceiptStackCard'
import { SettlementCard } from './components/SettlementCard'
import { SuggestionCard } from './components/SuggestionCard'
import { TurnEntrance } from './components/TurnEntrance'
import {
  type AssistantTurnItemData,
  buildAssistantTurnItems,
  isTurnItemContentEqual,
} from './components/turnStaleness'
import { UserBubble } from './components/UserBubble'
import { livePreviewModel } from './livePreview'
import { reviewChatSettlement } from './reviewChatSettlement'
import { buildTriageSnapshot, triageRevisionOf } from './triageSnapshot'
import { type AssistantTurn, useChatSession } from './useChatSession'
import { useReceiptAttachments } from './useReceiptAttachments'

type AssistantNavigation = StackNavigationProp<RootStackParamList>

const NO_QUESTIONS: readonly ContextChip[] = []

interface HistoryDividerData {
  label: string
  hint?: string
  empty?: boolean
  beforeIntro: boolean
}

type AssistantListTypes = {
  preview: ReactElement
  turn: AssistantTurnItemData
  conversationClear: { draft: boolean }
  intro: {
    headerInset: number
    columns: 0 | 1 | 2
    questions: readonly ContextChip[]
    entries: readonly ChatHistoryEntry[]
    todayISO: string
  }
  historyDivider: HistoryDividerData
}

const REFERENCE_LABEL: Record<QueryReferenceKind, string> = {
  recall: 'Consulta anterior',
  events: 'Detalle de la consulta',
  compare_previous: 'Comparación con la anterior',
}

function liveNoteCopy(intent: ChatIntent): { title: string; body: string } | null {
  if (intent === 'create_debt' || intent === 'create_receivable' || intent === 'transfer_pockets')
    return unavailableIntentCopy(intent)
  return null
}

const TurnRow = memo(function TurnRow({
  turn,
  debts,
  todayISO,
  onUndo,
  onSuggestion,
  linkActions,
  onMarkPaid,
  onMarkReceiptPaid,
  onCollectReceivable,
  onUndoReceivable,
  onPayDebt,
  onUndoDebtPayment,
  onEditReceipt,
  stale,
  readOnly = false,
  onRefresh,
  onReceiptEntered,
  onRetryNote,
  seenTurnIds,
}: {
  turn: AssistantTurn
  debts: readonly Debt[]
  todayISO: string
  onUndo: (turnId: string) => void
  onSuggestion: (turnId: string, patch: Partial<QuerySpec>) => void
  linkActions: AssistantActionBindings
  onMarkPaid: (turnId: string, event: AnswerEvent) => void
  onMarkReceiptPaid: (turnId: string) => void
  onCollectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  onUndoReceivable: (turnId: string, receivableId: string) => void
  onPayDebt: (turnId: string, debtId: string, dateISO: string) => void
  onUndoDebtPayment: (turnId: string) => void
  onEditReceipt: (ruleId: string, occurrenceKey?: string) => void
  /** Frozen answer is older than the current store revision. */
  stale: boolean
  /** Archived block: answer and receipt actions are hidden. */
  readOnly?: boolean
  onRefresh: (turnId: string) => void
  onReceiptEntered: (turnId: string) => void
  onRetryNote: (turnId: string) => void
  seenTurnIds: Set<string>
}) {
  const { colors, motion, spacing, typography } = useTheme()
  const handleReceiptEntered = useCallback(() => {
    onReceiptEntered(turn.id)
  }, [onReceiptEntered, turn.id])
  const actions = useMemo<AssistantActionBindings>(
    () => ({
      ...linkActions,
      apply_suggestion: (patch) => onSuggestion(turn.id, patch),
      mark_paid: (event) => onMarkPaid(turn.id, event),
      collect_receivable: (row) => onCollectReceivable(turn.id, row),
      undo_receivable: (receivableId) => onUndoReceivable(turn.id, receivableId),
      pay_debt: ({ debtId, dateISO }) => onPayDebt(turn.id, debtId, dateISO),
      undo_debt_payment: () => onUndoDebtPayment(turn.id),
    }),
    [
      linkActions,
      turn.id,
      onSuggestion,
      onMarkPaid,
      onCollectReceivable,
      onUndoReceivable,
      onPayDebt,
      onUndoDebtPayment,
    ],
  )
  const handleUndo = useCallback(() => onUndo(turn.id), [onUndo, turn.id])
  const handleMarkReceiptPaid = useCallback(
    () => onMarkReceiptPaid(turn.id),
    [onMarkReceiptPaid, turn.id],
  )
  const handleRefresh = useCallback(() => onRefresh(turn.id), [onRefresh, turn.id])
  const handleRetryNote = useCallback(() => onRetryNote(turn.id), [onRetryNote, turn.id])
  const cardHandlers =
    turn.kind === 'answer'
      ? answerCardHandlers(
          actions,
          {
            ...(turn.inlinePaid !== undefined ? { inlinePaidKeys: turn.inlinePaid } : {}),
            ...(turn.inlineCollections !== undefined
              ? { inlineCollections: turn.inlineCollections }
              : {}),
            ...(turn.inlineDebtPayment !== undefined
              ? { inlineDebtPayment: turn.inlineDebtPayment }
              : {}),
          },
          { query: turn.query, readOnly, stale },
        )
      : undefined
  const flightTurnIdRef = useRef<string | null>(null)
  if (turn.kind === 'receipt' && turn.enterFrom !== undefined) {
    flightTurnIdRef.current = turn.id
  }
  const receiptFlewIn =
    turn.kind === 'receipt' && (turn.enterFrom !== undefined || flightTurnIdRef.current === turn.id)
  const receiptCard =
    turn.kind === 'receipt' ? (
      <ReceiptCard
        receipt={turn.receipt}
        label={turn.label}
        movement={turn.movement}
        undone={turn.undone}
        historical={readOnly || turn.historical === true}
        onUndo={handleUndo}
        onMarkPaid={handleMarkReceiptPaid}
        onEdit={onEditReceipt}
        enterFrom={turn.enterFrom}
        onEntered={handleReceiptEntered}
      />
    ) : null

  return (
    <View
      layout={{
        paddingHorizontal: spacing.pageMargin,
        paddingBottom: spacing.lg,
      }}
    >
      {turn.kind === 'user' ? (
        <TurnEntrance
          id={turn.id}
          enabled={!readOnly}
          seenIds={seenTurnIds}
          offsetY={6}
          duration={motion.stateChange}
        >
          <UserBubble text={turn.text} />
        </TurnEntrance>
      ) : null}
      {turn.kind === 'answer' ? (
        <TurnEntrance id={turn.id} enabled={!readOnly} seenIds={seenTurnIds} offsetY={8}>
          {turn.reference ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
              layout={{ marginBottom: spacing.xs }}
            >
              {REFERENCE_LABEL[turn.reference]}
            </Text>
          ) : null}
          <View layout={{ gap: spacing.sm }}>
            {stale && !readOnly ? (
              <Card
                variant="warning"
                padding={spacing.xs}
                layout={{
                  margin: spacing.sm,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingHorizontal: spacing.md,
                }}
              >
                <Text
                  {...typography.titleMd}
                  color={colors.onWarningContainer}
                  layout={{ flex: 1 }}
                >
                  Desactualizada
                </Text>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Actualizar"
                  accessibilityLabel="Actualizar respuesta"
                  onPress={handleRefresh}
                />
              </Card>
            ) : null}
            <View style={{ opacity: stale && !readOnly ? 0.78 : 1 }}>
              <AnswerPulseContext.Provider value={!readOnly}>
                <AnswerTransition key={turn.id} query={turn.query}>
                  <AnswerCard
                    answer={turn.answer}
                    debts={debts}
                    todayISO={todayISO}
                    readOnly={readOnly}
                    {...(cardHandlers ?? {})}
                  />
                </AnswerTransition>
              </AnswerPulseContext.Provider>
              <AnswerActionLinks
                nodes={answerLinkNodes({
                  answer: turn.answer,
                  query: turn.query,
                  readOnly,
                  stale,
                  actions: linkActions,
                })}
              />
            </View>
          </View>
        </TurnEntrance>
      ) : null}
      {turn.kind === 'receipt' ? (
        receiptFlewIn ? (
          receiptCard
        ) : (
          <TurnEntrance id={turn.id} enabled={!readOnly} seenIds={seenTurnIds} offsetY={8}>
            {receiptCard}
          </TurnEntrance>
        )
      ) : null}
      {turn.kind === 'note' ? (
        <TurnEntrance id={turn.id} enabled={!readOnly} seenIds={seenTurnIds} offsetY={8}>
          <NoteCard
            tone={turn.tone}
            title={turn.title}
            body={turn.body}
            actionLabel={!readOnly && turn.retryable ? 'Reintentar' : undefined}
            onAction={!readOnly && turn.retryable ? handleRetryNote : undefined}
          />
        </TurnEntrance>
      ) : null}
      {turn.kind === 'receipts' ? (
        <TurnEntrance id={turn.id} enabled={!readOnly} seenIds={seenTurnIds} offsetY={8}>
          <ReceiptStackCard
            key={turn.id}
            itemIds={turn.itemIds}
            onOpen={(itemId) => actions.open_receipt?.(itemId)}
            onOpenReceipts={readOnly ? undefined : () => actions.open_receipts?.(undefined)}
          />
        </TurnEntrance>
      ) : null}
    </View>
  )
})

const AssistantTurnList = memo(function AssistantTurnList({
  dataSource,
  renderers,
  anchorItem,
  contentPadding,
  onScroll,
  refreshControl,
}: {
  contentPadding: { top: number; bottom: number }
  onScroll?: ReturnType<typeof useScrollingHeader>['onScroll']
  dataSource: ListDataSource<AssistantListTypes>
  renderers: ListRenderers<AssistantListTypes>
  anchorItem?: Pick<ListItem<AssistantListTypes>, 'type' | 'key'> & { alignment?: number }
  refreshControl: RefreshControl
}) {
  return (
    <List
      dataSource={dataSource}
      renderers={renderers}
      estimatedItemSize={96}
      contentPadding={contentPadding}
      onScroll={onScroll}
      anchorItem={anchorItem}
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      layout={{ flex: 1 }}
    />
  )
})

export function AssistantScreen() {
  const generation = useChatGeneration()
  return <AssistantSession key={generation} />
}

// Tabs stay mounted. Pause between samples on blur without making the entire
// session subscribe to focus changes during the transition back to Hoy.
function ChatWarmup({ todayISO }: { todayISO: string }) {
  const focused = useScreenFocused()
  const travelEnd = useMagdalenaTravelEnd('asistente')
  const step = useMemo(() => createChatWarmup(todayISO), [todayISO])
  useEffect(() => {
    if (!focused) return
    let frame: number | undefined
    let cancelled = false
    const advance = () => {
      if (!cancelled && step()) frame = requestAnimationFrame(advance)
    }
    // Parsing examples competes with binding the first messages. Real input
    // always goes straight to the parser, even while this task is pending.
    let pending: ReturnType<typeof setTimeout> | undefined
    const cancelStart = afterFirstPaint(() => {
      const remaining = travelEnd - performance.now()
      if (remaining > 0) pending = setTimeout(advance, remaining)
      else advance()
    })
    return () => {
      cancelled = true
      cancelStart()
      if (pending !== undefined) clearTimeout(pending)
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [focused, step, travelEnd])
  return null
}

function AssistantSession() {
  const layout = useAdaptiveLayout()
  const contentInsets = useAdaptiveContentInsets()
  const compact = layout.headerMode === 'compact'
  const [historyPreference, setHistoryPreference] = useState<
    Partial<Record<'compact' | 'tall', boolean>>
  >({})
  const heightMode = compact ? 'compact' : 'tall'
  const split = showHistoryPanel(layout.supportsTwoPanes, compact, historyPreference[heightMode])
  const splitRef = useRef(split)
  useEffect(() => {
    if (splitRef.current === split) return
    splitRef.current = split
    if (split) hapticImpact('light')
    else hapticSelection()
  }, [split])
  const { historyWidth, gutter } = conversationGeometry(layout.contentWidth, layout.adaptive, split)
  const navigation = useNavigation<AssistantNavigation>()
  const link = useRoute<ScreenRouteProp<AssistantStackParamList, 'Asistente'>>().params
  const consumedLink = useRef<string | undefined>(undefined)
  const [pendingPrompt, setPendingPrompt] = useState<string>()
  const { colors, spacing, typography, fontScale } = useTheme()
  const panelWidth = layout.contentWidth - historyWidth - 2 * (gutter + spacing.pageMargin)
  const columns = introColumns(compact, panelWidth, fontScale)
  const insets = useSafeAreaInsets()
  const measuredKeyboard = useKeyboardInset()
  const header = useScrollingHeader()
  const appKeyboard = useAppKeyboardInset()
  // Android resizes this screen when the keyboard appears (adjustResize), so the local
  // inset already reports 0 and padding by the app-level inset would lift the composer a
  // whole keyboard above it, squeezing the conversation out of view. The app-level value
  // is only a signal that the keyboard is open here.
  const keyboardInset = measuredKeyboard
  const keyboardOpen = measuredKeyboard > 0 || appKeyboard > 0
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const stateRevision = useStateRevision()
  const safeToSpend = useSafeToSpend()
  const { isBusiness } = useProfileRegistry()
  const cycle = usePayCycle()
  const cycleLabel =
    cycle.source === 'estimated' || cycle.days.length === 2 ? 'esta quincena' : 'este ciclo'
  const commitments = useCommitments()
  const { reminders } = useReminderPlan()
  const receiptsContext = useReceipts()
  const inboxContext = useInbox()
  const openReceipts = receiptsContext.openCount
  const pendingInbox = inboxContext.pendingCount
  const triageSnapshot = useMemo(
    () =>
      buildTriageSnapshot({
        inboxLoaded: inboxContext.loaded,
        inboxItems: inboxContext.items,
        receiptsLoaded: receiptsContext.loaded,
        receiptItems: receiptsContext.items,
      }),
    [inboxContext.loaded, inboxContext.items, receiptsContext.loaded, receiptsContext.items],
  )
  const triageRevision = useMemo(() => triageRevisionOf(triageSnapshot), [triageSnapshot])

  const {
    turns,
    input,
    setInput,
    interpretation,
    settlement,
    changeSettlement,
    cancelSettlement,
    confirmSettlement,
    bankResult,
    topCandidate,
    batchCandidates,
    alternatives,
    selectAlternative,
    canCommit,
    missing,
    localInferring,
    cloudPrefetching,
    inferringSource,
    devResolutionSource,
    localOrigin,
    gateNotice,
    foreignCurrency,
    retryNote,
    pickAmount,
    amountPickFor,
    hasUsefulParse,
    commit,
    commitBatch,
    respond,
    applySuggestion,
    markPaid,
    markReceiptPaid,
    collectReceivable,
    undoReceivable,
    payDebt,
    undoDebtPayment,
    transferFromHandoff,
    dismissPreviewAfterFormSave,
    refreshAnswer,
    undo,
    clear,
    clearReceiptFlight,
    appendReceipts,
    pendingFreshTurnIds,
    historyEntries,
    historyBlocks,
    loadPreviousHistory,
    resumeHistory,
    clearArchivedHistory,
    inputRef,
    focusInput,
  } = useChatSession({ triage: triageSnapshot, triageRevision })
  const seenTurnIdsRef = useRef<Set<string> | null>(null)
  const seedSeenAfterResumeRef = useRef(false)
  if (seenTurnIdsRef.current === null) {
    seenTurnIdsRef.current = new Set(turns.map((turn) => turn.id))
  } else if (seedSeenAfterResumeRef.current) {
    for (const turn of turns) seenTurnIdsRef.current.add(turn.id)
    seedSeenAfterResumeRef.current = false
  }
  const seenTurnIds = seenTurnIdsRef.current
  const attachments = useReceiptAttachments(appendReceipts)

  const [refreshing, setRefreshing] = useState(false)
  const [historyNotice, setHistoryNotice] = useState<'none' | 'empty'>('none')
  const latestTurnId = turns.at(-1)?.id
  const [historyFocus, setHistoryFocus] = useState<{ turnId?: string }>()
  const [composerPlaceholder, setComposerPlaceholder] = useState<string | undefined>(undefined)
  const [formSavedNote, setFormSavedNote] = useState(false)
  // Destination picked in the handoff card; a transfer never invents one.
  const [handoffDestination, setHandoffDestination] = useState<PocketId | undefined>(undefined)
  // Snapshot taken when a suggestion opens the movement form: if a matching
  // new rule exists on return, the form already saved this movement.
  const formWatchRef = useRef<{
    draft: MovementDraft
    knownRuleIds: ReadonlySet<string>
  } | null>(null)
  useEffect(() => {
    if (refreshing) setRefreshing(false)
  }, [refreshing])

  const previewRef = useRef<ViewRef | null>(null)

  const currentPreviewFlight = useCallback((): ChatCardFlight | undefined => {
    const frame = previewRef.current?.getFrameInWindow()
    return frame && frame.width > 0 && frame.height > 0 ? { x: frame.x, y: frame.y } : undefined
  }, [])

  // Capture where the preview sits before the turn is appended: the new receipt
  // starts from that point and animates up to its place in the conversation.
  const commitWithFlight = useCallback(
    (candidate?: ChatCandidate) => {
      commit(candidate, currentPreviewFlight())
    },
    [commit, currentPreviewFlight],
  )

  const handlePick = useCallback(
    (prompt: string) => {
      setComposerPlaceholder(undefined)
      setFormSavedNote(false)
      setHandoffDestination(undefined)
      inputRef.current?.blur()
      setInput(prompt)
    },
    [inputRef, setInput],
  )

  const handleChangeText = useCallback(
    (text: string) => {
      setPendingPrompt(undefined)
      setComposerPlaceholder(undefined)
      setFormSavedNote(false)
      setHandoffDestination(undefined)
      setInput(text)
    },
    [setInput],
  )

  const loadHistoryFromPull = useCallback(() => {
    // Android pushes the refresh spinner off-screen; this is the only cue.
    hapticSelection()
    setRefreshing(true)
    setHistoryFocus({ turnId: latestTurnId })
    const loaded = loadPreviousHistory()
    setHistoryNotice(loaded ? 'none' : 'empty')
  }, [latestTurnId, loadPreviousHistory])

  useEffect(() => {
    if (!link || link.linkId === consumedLink.current) return
    consumedLink.current = link.linkId
    if (input.trim() && input !== link.prompt) setPendingPrompt(link.prompt)
    else handleChangeText(link.prompt)
  }, [link, input, handleChangeText])

  const resetConversationView = useCallback(() => {
    setPendingPrompt(undefined)
    inputRef.current?.blur()
    setHandoffDestination(undefined)
    setRefreshing(false)
    setHistoryNotice('none')
    setHistoryFocus(undefined)
    setComposerPlaceholder(undefined)
    setFormSavedNote(false)
    formWatchRef.current = null
  }, [inputRef])

  const handleClear = useCallback(() => {
    clear()
    resetConversationView()
  }, [clear, resetConversationView])

  const handleResume = useCallback(
    (id: string) => {
      if (!resumeHistory(id)) return false
      seedSeenAfterResumeRef.current = true
      resetConversationView()
      return true
    },
    [resumeHistory, resetConversationView],
  )

  const settlementReview = useMemo(
    () => settlement && reviewChatSettlement(settlement, state, todayISO),
    [settlement, state, todayISO],
  )
  const headerTop = getFloatingHeaderContentOffset(
    insets.top,
    false,
    layout.headerMode === 'compact',
  )
  const bankActive =
    bankResult !== null &&
    bankResult.status !== 'rejected' &&
    (bankResult.status === 'accepted' || bankResult.observation !== undefined)
  const handoff = interpretation?.parsed.handoff
  const clarifyDraft =
    topCandidate?.intent === 'create_movement'
      ? topCandidate.draft
      : interpretation?.parsed.intent === 'create_movement'
        ? interpretation.parsed.candidates[0]?.draft
        : undefined
  const needsClarification =
    missing.length > 0 &&
    !!clarifyDraft &&
    !handoff &&
    !interpretation?.answer &&
    batchCandidates.length < 2
  useEffect(() => {
    if (!handoff) setHandoffDestination(undefined)
  }, [handoff])
  const handoffTo =
    handoff?.intent === 'transfer_pockets' ? (handoffDestination ?? handoff.prefill.to) : undefined
  const { enabled: cloudEnabled, hasApiKey: cloudHasApiKey } = useCloudAssistant()
  const cloudFallbackReady = cloudEnabled && cloudHasApiKey
  const lexicalAwaitingCloud =
    cloudFallbackReady &&
    !localOrigin &&
    interpretation !== null &&
    shouldCloudFallback(interpretation)
  const liveNote =
    topCandidate || interpretation?.answer || handoff
      ? null
      : liveNoteCopy(interpretation?.parsed.intent ?? 'unknown')
  const showLive =
    !settlement &&
    !lexicalAwaitingCloud &&
    gateNotice?.kind !== 'overdraft' &&
    !bankActive &&
    (hasUsefulParse || handoff !== undefined || localOrigin) &&
    interpretation !== null &&
    (needsClarification ||
      topCandidate !== undefined ||
      interpretation.answer !== undefined ||
      handoff !== undefined ||
      liveNote !== null)
  const liveAnswer = interpretation?.answer
  const liveQuery = interpretation?.query
  const livePreview = useMemo(
    () => (liveAnswer ? livePreviewModel(liveAnswer) : null),
    [liveAnswer],
  )
  // Foreign currency blocks registration (candidate/handoff), not queries.
  const foreignBlocksSend =
    foreignCurrency && (!!settlement || topCandidate !== undefined || handoff !== undefined)
  const showPreview =
    !!settlement ||
    bankActive ||
    showLive ||
    foreignBlocksSend ||
    !!gateNotice ||
    !!(pendingPrompt && input.trim())
  const showIntro = !showPreview && turns.length === 0 && input.trim() === ''
  const paymentLabel = useMemo(() => {
    if (!showIntro) return
    // Both selectors already return chronological order. Keep past reminders
    // as the fallback when there is no payment reminder today or later.
    const reminder =
      reminders.find((item) => item.kind === 'payment_due' && item.dateISO >= todayISO) ??
      reminders.find((item) => item.kind === 'payment_due')
    if (reminder?.title != null) return reminder.title
    const next = commitments.find(
      (item) => item.direction === 'out' && item.status !== 'paid' && item.dateISO >= todayISO,
    )
    if (!next) return
    return next.dateISO === todayISO ? `Hoy pagas ${next.title}` : `Próximo pago: ${next.title}`
  }, [showIntro, reminders, commitments, todayISO])
  const questions = useMemo(() => {
    if (!showIntro) return NO_QUESTIONS
    const contextChips = buildContextChips({
      cycleLabel,
      isBusiness,
      paymentLabel,
      pendingReceipts: openReceipts,
      pendingInbox,
    })
    return [
      {
        id: 'spend',
        label: assistantStarters.spend.prompt,
        prompt: assistantStarters.spend.prompt,
      },
      ...contextChips,
      {
        id: 'expenses',
        label: assistantStarters.expenses.prompt,
        prompt: assistantStarters.expenses.prompt,
      },
    ].slice(0, 4)
  }, [showIntro, cycleLabel, isBusiness, paymentLabel, openReceipts, pendingInbox])
  const roundedIntro = showIntro && columns === 0
  const historyItems = useMemo<ListItem<AssistantListTypes>[]>(() => {
    const items: ListItem<AssistantListTypes>[] = []
    if (historyNotice === 'empty') {
      const hasLoadedBlocks = historyBlocks.length > 0
      items.push({
        key: 'history-empty',
        type: 'historyDivider',
        data: {
          label: hasLoadedBlocks
            ? 'No hay más mensajes anteriores'
            : 'Aún no hay mensajes anteriores',
          empty: true,
          beforeIntro: roundedIntro && !hasLoadedBlocks,
          ...(hasLoadedBlocks
            ? {}
            : { hint: 'La conversación actual aparecerá aquí al iniciar otra.' }),
        },
      })
    }
    for (const block of historyBlocks) {
      const turns = buildAssistantTurnItems(block.turns, stateRevision, true, triageRevision).map(
        (item) => ({
          ...item,
          key: `history-${block.id}-${item.key}`,
        }),
      )
      items.push(...turns)
      items.push({
        key: `history-divider-${block.id}`,
        type: 'historyDivider',
        data: {
          label: historyDividerLabel(block.updatedAtISO, todayISO),
          beforeIntro: roundedIntro && block === historyBlocks.at(-1),
        },
      })
    }
    return items
  }, [historyBlocks, historyNotice, roundedIntro, stateRevision, todayISO, triageRevision])

  useEffect(() => {
    if (showPreview) setHistoryFocus(undefined)
  }, [showPreview])
  // The first welcome row paints its own tint behind the floating header.
  const floatingInset = showPreview ? 0 : headerTop
  const introInset = showIntro && !historyItems.length ? floatingInset : 0
  const riverHeader = useMagdalenaEnabled() && !showIntro && !showPreview && !keyboardOpen
  const riverHeight = riverHeader ? headerTop + spacing.xl * 2 : 0
  const [dataSource] = useState(() =>
    createListDataSource<AssistantListTypes>({
      isContentEqualByType: {
        turn: (oldItem, newItem) => isTurnItemContentEqual(oldItem.data, newItem.data),
        conversationClear: (a, b) => a.data.draft === b.data.draft,
        intro: (a, b) =>
          a.data.headerInset === b.data.headerInset &&
          a.data.columns === b.data.columns &&
          a.data.questions === b.data.questions &&
          a.data.entries === b.data.entries &&
          a.data.todayISO === b.data.todayISO,
        historyDivider: (oldItem, newItem) =>
          oldItem.data.label === newItem.data.label &&
          oldItem.data.hint === newItem.data.hint &&
          oldItem.data.beforeIntro === newItem.data.beforeIntro &&
          oldItem.data.empty === newItem.data.empty,
      },
    }),
  )
  const listItems = useMemo<ListItem<AssistantListTypes>[]>(() => {
    const items: ListItem<AssistantListTypes>[] = []
    items.push(...historyItems)
    if (showIntro)
      items.push({
        key: 'intro',
        type: 'intro',
        data: {
          headerInset: introInset,
          entries: split ? [] : historyEntries,
          todayISO,
          questions,
          columns,
        },
      })
    items.push(
      ...buildAssistantTurnItems(turns, stateRevision, false, triageRevision, pendingFreshTurnIds),
    )
    return items
  }, [
    historyEntries,
    introInset,
    questions,
    split,
    columns,
    todayISO,
    historyItems,
    showIntro,
    turns,
    stateRevision,
    triageRevision,
    pendingFreshTurnIds,
  ])

  const navigator = useMemo(
    () =>
      createAssistantNavigationAdapter(navigation, {
        blurInput: () => inputRef.current?.blur(),
      }),
    [inputRef, navigation],
  )

  const linkActions = useMemo(() => createAssistantNavigationBindings(navigator), [navigator])

  const openMovementEdit = useCallback(
    (ruleId: string, occurrenceKey?: string) => {
      inputRef.current?.blur()
      if (occurrenceKey) {
        markExplicitSubPageNavigation()
        const target = {
          screen: 'PlanTab' as const,
          params: {
            screen: 'MovimientoDetalle',
            initial: false,
            pop: true,
            params: { occurrenceKey },
          },
        }
        navigation.navigate('MainTabs', target)
        return
      }
      navigation.navigate('MovimientoFormSheet', { ruleId })
    },
    [navigation, inputRef],
  )

  const renderers = useMemo<ListRenderers<AssistantListTypes>>(
    () => ({
      preview: ({ item }) => (
        <View
          layout={{
            paddingHorizontal: spacing.pageMargin,
            paddingTop: spacing.sm,
            gap: spacing.xs,
          }}
        >
          {item.data}
        </View>
      ),
      turn: ({ item }) => (
        <TurnRow
          turn={item.data.turn}
          debts={state.debts}
          todayISO={todayISO}
          stale={item.data.stale}
          readOnly={item.data.readOnly === true}
          onUndo={undo}
          onSuggestion={applySuggestion}
          linkActions={linkActions}
          onMarkPaid={markPaid}
          onMarkReceiptPaid={markReceiptPaid}
          onCollectReceivable={collectReceivable}
          onUndoReceivable={undoReceivable}
          onPayDebt={payDebt}
          onUndoDebtPayment={undoDebtPayment}
          onEditReceipt={openMovementEdit}
          onRefresh={refreshAnswer}
          onReceiptEntered={clearReceiptFlight}
          onRetryNote={retryNote}
          seenTurnIds={seenTurnIds}
        />
      ),
      conversationClear: ({ item }) => (
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: spacing.pageMargin,
            gap: spacing.sm,
          }}
        >
          <View layout={{ flex: 1, height: 1 }} style={{ background: colors.outlineVariant }} />
          <Button
            variant="ghost"
            size="sm"
            title="Limpiar"
            accessibilityLabel={item.data.draft ? 'Descartar borrador' : 'Limpiar conversación'}
            onPress={handleClear}
          />
          <View layout={{ flex: 1, height: 1 }} style={{ background: colors.outlineVariant }} />
        </View>
      ),
      intro: ({ item }) => <IntroCard {...item.data} onPick={handlePick} onResume={handleResume} />,
      historyDivider: ({ item }) => <ChatHistoryDivider {...item.data} />,
    }),
    [
      colors.outlineVariant,
      spacing.pageMargin,
      spacing.sm,
      spacing.xs,
      handleClear,
      collectReceivable,
      undoReceivable,
      handlePick,
      applySuggestion,
      markPaid,
      markReceiptPaid,
      linkActions,
      clearReceiptFlight,
      openMovementEdit,
      payDebt,
      undoDebtPayment,
      refreshAnswer,
      retryNote,
      seenTurnIds,
      handleResume,
      state.debts,
      todayISO,
      undo,
    ],
  )

  const loadedBlock = historyBlocks[0]
  const historyDividerKey =
    historyNotice === 'empty' ? 'history-empty' : loadedBlock && `history-divider-${loadedBlock.id}`
  const anchorItem = useMemo(
    () =>
      conversationAnchor(
        turns,
        historyFocus && historyFocus.turnId === latestTurnId ? historyDividerKey : undefined,
        showPreview,
      ),
    [historyDividerKey, historyFocus, latestTurnId, turns, showPreview],
  )
  const bottomPadding = keyboardOpen
    ? insets.bottom + keyboardInset + spacing.xs
    : getFloatingBottomContentOffset(insets.bottom, layout.adaptive) -
      (layout.adaptive ? 0 : spacing.sm)
  const backdropRef = useRef<ViewRef | null>(null)
  const conversationRef = useRef<ViewRef | null>(null)
  const dockRef = useRef<ViewRef | null>(null)
  const [dockHeight, setDockHeight] = useState(CHAT_BUTTON_SIZE + 2 * spacing.xs)
  const measureDock = useCallback(() => {
    const height = dockRef.current?.getFrame().height
    if (height && height > 0) setDockHeight(Math.ceil(height))
  }, [])
  // Let messages pass behind the dock while keeping the last action reachable.
  const contentPadding = useMemo(
    () => ({
      top: introInset || riverHeader ? 0 : floatingInset,
      bottom: bottomPadding + dockHeight + spacing.sm,
      right: contentInsets.right,
    }),
    [
      introInset,
      riverHeader,
      floatingInset,
      bottomPadding,
      dockHeight,
      contentInsets.right,
      spacing.sm,
    ],
  )
  // Blend the native spinner with the canvas: the themed history icon in the
  // divider is the visible pull indicator. On Android the SwipeRefreshLayout
  // draws a white circle that cannot be recolored from JS, so push it
  // offscreen; the pull gesture still works.
  const refreshControl = useMemo<RefreshControl>(
    () => ({
      onRefresh: loadHistoryFromPull,
      refreshing,
      tintColor: colors.primaryContainer,
      progressViewOffset: Platform.OS === 'android' ? -160 : 0,
    }),
    [colors.primaryContainer, loadHistoryFromPull, refreshing],
  )

  const pockets = useMemo(() => activePockets(state), [state])

  // Same suggestion at the other ambiguous amount scales, so the card's
  // scale chips switch to a real candidate instead of a synthetic draft.
  const amountVariantCandidates = useMemo<readonly ChatCandidate[]>(() => {
    if (topCandidate?.intent !== 'create_movement') return []
    const draft = topCandidate.draft
    // Visible (override-applied) candidates: a real variant only matches when
    // it still agrees with the adjusted draft, otherwise the card falls back
    // to a synthetic amount variant built from the adjusted top candidate.
    return [topCandidate, ...alternatives].filter(
      (candidate) =>
        candidate.intent === 'create_movement' &&
        candidate.draft.kind === draft.kind &&
        candidate.draft.frequency === draft.frequency &&
        candidate.draft.title === draft.title &&
        candidate.draft.category === draft.category &&
        candidate.draft.startDateISO === draft.startDateISO &&
        candidate.draft.pocketId === draft.pocketId,
    )
  }, [alternatives, topCandidate])

  const handleClarifyPick = useCallback(
    (slot: ChatSlot, option: ClarifyChipOption) => {
      if (option.insertText) {
        const next = input.trim() ? `${input.trim()} ${option.insertText}` : option.insertText
        setInput(next)
      }
      setComposerPlaceholder(option.placeholder ?? clarifySlotPlaceholder(slot))
      focusInput()
    },
    [focusInput, input, setInput],
  )

  const openForm = useCallback(() => {
    // A foreign-currency amount must not prefill the COP form silently.
    const pick = topCandidate ? amountPickFor(topCandidate) : undefined
    const draft =
      foreignCurrency || !clarifyDraft
        ? undefined
        : pick === undefined
          ? clarifyDraft
          : { ...clarifyDraft, amount: pick, ambiguousAmount: false }
    // Remember the rules that existed before opening: a matching new rule on
    // return means the form already registered this movement (Q5).
    formWatchRef.current = draft
      ? { draft: { ...draft }, knownRuleIds: new Set(state.rules.map((rule) => rule.id)) }
      : null
    navigation.navigate('MovimientoFormSheet', draft ? { draft } : {})
  }, [amountPickFor, clarifyDraft, foreignCurrency, navigation, state.rules, topCandidate])

  const openHandoff = useCallback(
    (next: ChatHandoff) => {
      if (openHandoffForm(navigator, next)) setInput('')
    },
    [navigator, setInput],
  )

  const handoffActions = useMemo<AssistantActionBindings>(() => {
    if (handoff === undefined) return {}
    if (handoff.intent === 'transfer_pockets' && handoffTo !== undefined) {
      return {
        open_handoff_form: () =>
          openHandoff({ ...handoff, prefill: { ...handoff.prefill, to: handoffTo } }),
        confirm_transfer: () => transferFromHandoff({ ...handoff.prefill, to: handoffTo }),
      }
    }
    return {
      open_handoff_form: () => openHandoff(handoff),
    }
  }, [handoff, handoffTo, openHandoff, transferFromHandoff])

  // Returning from the movement form with a matching new rule means the
  // preview movement is already saved: clear it instead of offering it again.
  // The revision-driven check only consumes the watch on a match; regaining
  // focus always clears it, so a cancelled form cannot leave a stale watch.
  const checkFormSaveWatch = useCallback(() => {
    const watch = formWatchRef.current
    if (!watch) return
    if (!findNewSavedRule(watch.draft, state.rules, watch.knownRuleIds)) return
    formWatchRef.current = null
    dismissPreviewAfterFormSave()
    setFormSavedNote(true)
  }, [dismissPreviewAfterFormSave, state.rules])

  const clearFormWatchOnFocus = useCallback(() => {
    const watch = formWatchRef.current
    formWatchRef.current = null
    if (!watch) return
    if (!findNewSavedRule(watch.draft, state.rules, watch.knownRuleIds)) return
    dismissPreviewAfterFormSave()
    setFormSavedNote(true)
  }, [dismissPreviewAfterFormSave, state.rules])

  // biome-ignore lint/correctness/useExhaustiveDependencies: recheck a pending form after any financial commit.
  useEffect(() => {
    checkFormSaveWatch()
  }, [checkFormSaveWatch, stateRevision])

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', clearFormWatchOnFocus)
    return unsubscribe
  }, [clearFormWatchOnFocus, navigation])

  // The send arrow executes the current handoff — opening its form, or the
  // transfer itself — instead of committing a movement that does not exist.
  const handleSend = useCallback(() => {
    if (handoff && !topCandidate && !bankActive) {
      if (handoffActions.confirm_transfer) {
        handoffActions.confirm_transfer(undefined)
      } else {
        handoffActions.open_handoff_form?.(undefined)
      }
      return
    }
    commitWithFlight()
  }, [bankActive, commitWithFlight, handoff, handoffActions, topCandidate])

  const { enabled: localEnabled, status: localStatus, warmup } = useLocalModel()
  const localFallbackReady = localEnabled && localStatus.installed
  // Android can evict the prefix without updating JS. Let native check it once
  // per visit, even when the last status still says the model is loaded.
  useEffect(() => {
    if (!localFallbackReady) return
    return afterFirstPaint(() => void warmup())
  }, [localFallbackReady, warmup])
  const sendDisabled =
    localInferring ||
    foreignBlocksSend ||
    input.trim().length === 0 ||
    bankActive ||
    (!localFallbackReady && !cloudFallbackReady && topCandidate !== undefined && !canCommit)

  const openHistory = () =>
    navigation.navigate('HistorialAsistenteSheet', {
      entries: historyEntries,
      onResume: handleResume,
      onClearAll: clearArchivedHistory,
      onDelete: clearArchivedHistory,
    })
  const preview = showPreview ? (
    <>
      {bankActive && bankResult ? (
        <EnteringView>
          <BankMessageCard
            result={bankResult}
            input={input}
            onOpenSheet={() => navigation.navigate('AnalizarMensajeSheet', { prefill: input })}
          />
        </EnteringView>
      ) : null}

      {!bankActive && foreignBlocksSend ? (
        <EnteringView>
          <NoteCard
            tone="warning"
            title="Otra moneda"
            body="Esto parece una cantidad en otra moneda y SanQuincena registra en COP. Escríbelo en pesos colombianos para registrarlo."
          />
        </EnteringView>
      ) : null}

      {settlement && settlementReview && !bankActive && !foreignBlocksSend ? (
        <SettlementCard
          draft={settlement}
          review={settlementReview}
          state={state}
          todayISO={todayISO}
          onChange={(patch) => {
            if (!patch.independent) {
              changeSettlement(patch)
              return
            }
            const kind = settlement.direction === 'collect' ? 'income' : 'expense'
            cancelSettlement()
            navigation.navigate('MovimientoFormSheet', {
              ...(settlement.dateISO === todayISO && settlement.affectsCash
                ? { recordedKind: kind }
                : {}),
              draft: {
                kind,
                title: settlement.party,
                amount: settlement.amount,
                frequency: 'once',
                startDateISO: settlement.dateISO,
                pocketId: settlement.pocketId ?? OPERATING_POCKET_ID,
                provenance: {},
                ambiguousAmount: false,
              },
            })
          }}
          onCancel={cancelSettlement}
          onConfirm={() => {
            if (settlementReview.order) confirmSettlement(settlementReview.order)
          }}
        />
      ) : null}

      {showLive && !foreignBlocksSend && batchCandidates.length >= 2 ? (
        <EnteringView>
          <BatchSuggestionCard
            onPickAmount={pickAmount}
            candidates={batchCandidates}
            todayISO={todayISO}
            pockets={pockets}
            viewRef={previewRef}
            onCommitAll={(effective) => {
              const flight = currentPreviewFlight()
              commitBatch([...effective], {
                answer: interpretation?.answer,
                query: interpretation?.query,
                ...(flight !== undefined ? { enterFrom: flight } : {}),
              })
            }}
            onCommitOne={(candidate) => commitWithFlight(candidate)}
            onCommitOneOnly={(candidate) => {
              if (candidate.intent === 'create_movement') {
                commitWithFlight({ ...candidate, registrationMode: 'register' })
              }
            }}
          />
        </EnteringView>
      ) : showLive && !foreignBlocksSend && needsClarification ? (
        <EnteringView>
          <ClarifyCard
            draft={clarifyDraft}
            pocket={pockets.find((p) => p.id === clarifyDraft?.pocketId)?.name}
            missing={missing}
            onOpenForm={openForm}
            onPickOption={handleClarifyPick}
          />
        </EnteringView>
      ) : showLive && !foreignBlocksSend && topCandidate ? (
        <EnteringView>
          <View layout={{ gap: spacing.xs }}>
            <SuggestionCard
              alternatives={alternatives}
              onSelectAlternative={selectAlternative}
              selectedAmount={amountPickFor(topCandidate)}
              onSelectedAmountChange={(amount) => {
                if (topCandidate) pickAmount(topCandidate, amount)
              }}
              candidate={topCandidate}
              todayISO={todayISO}
              pockets={pockets}
              amountVariantCandidates={amountVariantCandidates}
              canCommit={canCommit}
              viewRef={previewRef}
              onCommit={(variant) => commitWithFlight(variant ?? topCandidate)}
              onCommitOnly={
                topCandidate.intent === 'create_movement'
                  ? (variant) => {
                      const target = variant ?? topCandidate
                      commitWithFlight(
                        target.intent === 'create_movement'
                          ? { ...target, registrationMode: 'register' }
                          : target,
                      )
                    }
                  : undefined
              }
              onIncompletePress={focusInput}
              availableToSpend={safeToSpend.available}
            />
          </View>
        </EnteringView>
      ) : null}

      {showLive && !foreignBlocksSend && !topCandidate && handoff ? (
        <EnteringView>
          <HandoffCard
            handoff={handoff}
            onOpen={() => handoffActions.open_handoff_form?.(undefined)}
            onConfirm={
              handoff.intent === 'transfer_pockets' && handoffTo !== undefined
                ? () => handoffActions.confirm_transfer?.(undefined)
                : undefined
            }
            pockets={pockets}
            destinationPocketId={handoffDestination}
            onSelectDestination={(pocketId) => setHandoffDestination(pocketId)}
          />
        </EnteringView>
      ) : null}

      {showLive && !topCandidate && liveAnswer ? (
        <EnteringView>
          {livePreview ? (
            <LiveAnswerPreview
              answer={liveAnswer}
              onRespond={sendDisabled ? undefined : handleSend}
            />
          ) : (
            <AnswerCard
              answer={liveAnswer}
              {...answerCardHandlers(
                {
                  ...(linkActions.open_filter !== undefined
                    ? { open_filter: linkActions.open_filter }
                    : {}),
                  apply_suggestion: (patch) =>
                    liveQuery ? respond(patch, liveQuery) : respond(patch),
                },
                {},
                { query: liveQuery, preview: true },
              )}
            />
          )}
        </EnteringView>
      ) : null}

      {showLive && liveNote ? (
        <NoteCard tone="neutral" title={liveNote.title} body={liveNote.body} />
      ) : null}

      {gateNotice ? (
        <NoteCard
          tone="warning"
          title={gateNotice.title}
          body={gateNotice.body}
          actionLabel={gateNotice.onConfirm ? 'Dejar en negativo' : undefined}
          onAction={gateNotice.onConfirm}
        />
      ) : null}

      {pendingPrompt && input.trim() ? (
        <View layout={{ paddingHorizontal: spacing.md }}>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {pendingPrompt}
          </Text>
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button
              title="Conservar borrador"
              variant="ghost"
              size="sm"
              onPress={() => setPendingPrompt(undefined)}
            />
            <Button
              title="Reemplazar"
              variant="tonal"
              size="sm"
              onPress={() => handleChangeText(pendingPrompt)}
            />
          </View>
        </View>
      ) : null}
    </>
  ) : null

  const questionId = turns.findLast((turn) => turn.kind === 'user')?.id
  const publishedQuestion = useRef(questionId)
  useLayoutEffect(() => {
    // Android moves the viewport instead of animating cells for a new leading anchor.
    const animateScroll =
      Platform.OS === 'android' &&
      questionId !== undefined &&
      questionId !== publishedQuestion.current
    publishedQuestion.current = questionId
    const tail = conversationTail(preview, showIntro, turns.length)
    dataSource.replaceData([...listItems, ...tail], animateScroll)
  }, [dataSource, listItems, questionId, preview, showIntro, turns.length])

  return (
    <View layout={{ flex: 1, flexDirection: 'row' }} style={{ background: colors.canvas }}>
      <ChatWarmup todayISO={todayISO} />
      {split ? (
        <ConversationHistoryPanel
          width={historyWidth}
          entries={historyEntries}
          onResume={handleResume}
          onManage={openHistory}
        />
      ) : null}
      <View
        layout={{
          flex: 1,
          marginHorizontal: gutter,
          paddingTop: showPreview ? headerTop : 0,
        }}
      >
        <View
          ref={backdropRef}
          layout={{ flex: 1, marginTop: riverHeight }}
          style={{ background: colors.canvas }}
        >
          {/* Keep the live blur source stationary while its content slides into place. */}
          <View ref={conversationRef} layout={{ flex: 1 }}>
            <AssistantTurnList
              dataSource={dataSource}
              renderers={renderers}
              anchorItem={anchorItem}
              contentPadding={contentPadding}
              onScroll={showPreview ? undefined : header.onScroll}
              refreshControl={refreshControl}
            />
          </View>
        </View>
        {riverHeader ? <MagdalenaChatHeader list={conversationRef} height={riverHeight} /> : null}
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: keyboardInset,
            height: bottomPadding - keyboardInset + dockHeight + spacing.xl + spacing.sm,
          }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [
                `${colors.surfaceFade}00`,
                `${colors.surfaceFade}A6`,
                `${colors.surfaceFade}D9`,
                `${colors.surfaceFade}F2`,
              ],
              locations: [0, 0.24, 0.55, 1],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
        <View
          ref={dockRef}
          layout={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: bottomPadding,
            paddingLeft: spacing.pageMargin,
            paddingRight: spacing.pageMargin + contentInsets.right,
            gap: spacing.xs,
          }}
        >
          {formSavedNote && input.trim() === '' ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              numberOfLines={1}
              layout={{ paddingHorizontal: spacing.sm }}
            >
              Registrado desde el formulario
            </Text>
          ) : null}
          {__DEV__ && devResolutionSource !== null ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight={typography.labelSm.fontWeight}
              layout={{ alignSelf: 'flex-end', paddingHorizontal: spacing.sm }}
            >
              {`Motor: ${
                devResolutionSource === 'cloud'
                  ? 'Gemini'
                  : devResolutionSource === 'learned'
                    ? 'Aprendido'
                    : devResolutionSource === 'local'
                      ? 'Local'
                      : 'Léxico'
              }`}
            </Text>
          ) : null}
          <ChatComposer
            backdropRef={backdropRef}
            onLayoutCommit={measureDock}
            value={input}
            onChangeText={handleChangeText}
            onSend={handleSend}
            placeholder={settlement ? 'Escribe una corrección' : composerPlaceholder}
            onScanReceipt={attachments.scanReceipt}
            onPasteImage={attachments.pasteImage}
            onPickImages={attachments.pickImages}
            attachmentsBusy={attachments.busy}
            attachmentHint={
              attachments.hint || (cloudPrefetching && !localInferring ? 'Consultando Gemini…' : '')
            }
            inferring={localInferring}
            inferringLabel={
              inferringSource === 'cloud'
                ? 'Consultando Gemini…'
                : inferringSource === 'local'
                  ? 'Analizando en el teléfono…'
                  : undefined
            }
            sendDisabled={sendDisabled}
            inputRef={inputRef}
          />
        </View>

        <ChatHeader
          scroll={header}
          blurSourceRef={backdropRef}
          onNew={handleClear}
          canReset={turns.length > 0 || input.trim() !== ''}
          historyVisible={split}
          onToggleHistory={
            layout.supportsTwoPanes
              ? () => setHistoryPreference((current) => ({ ...current, [heightMode]: !split }))
              : undefined
          }
          archivedCount={layout.supportsTwoPanes ? 0 : historyEntries.length}
          onOpenHistory={openHistory}
          onOpenSettings={() => {
            inputRef.current?.blur()
            navigation.navigate('PerfilConfig', { tab: 'captura', assistantFirst: true })
          }}
        />
      </View>
    </View>
  )
}
