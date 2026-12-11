import { Platform } from 'nitro-ui-core'
import { useNavigation } from 'nitro-ui-navigation'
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
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  EnteringView,
  getFloatingHeaderContentOffset,
  useAppKeyboardInset,
} from '../../components/ui'
import { warmChatEngine } from '../../domain/chat/interpret'
import type {
  AnswerEvent,
  AnswerFilter,
  AnswerReceivableRow,
  QueryReferenceKind,
  QuerySpec,
} from '../../domain/chat/query/types'
import {
  type ChatCandidate,
  type ChatHandoff,
  type ChatIntent,
  type ChatSlot,
  type MovementDraft,
} from '../../domain/chat/types'
import { resolvePayCycle } from '../../domain/payCycle'
import { activePockets } from '../../domain/pockets'
import { computeSafeToSpend } from '../../domain/safeToSpend'
import type { Debt, PocketId } from '../../domain/types'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { afterFirstPaint } from '../../state/afterFirstPaint'
import {
  useCommitments,
  useFinancialPreferences,
  useFinancialState,
  useProjection,
  useReminderPlan,
  useStateRevision,
  useTodayISO,
} from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import { useLocalModel } from '../../state/LocalModelStore'
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'
import { answerFilterToTimelineParams } from './assistantFilterLink'
import { type ClarifyChipOption, clarifySlotPlaceholder } from './chatSessionCopy'
import { AssistantGlow } from './components/AssistantGlow'
import { AnswerCard } from './components/answer'
import { BankMessageCard } from './components/BankMessageCard'
import { BatchSuggestionCard, batchCarouselHeight } from './components/BatchSuggestionCard'
import { ChatComposer } from './components/ChatComposer'
import { ChatHeader } from './components/ChatHeader'
import { ChatHistoryDivider, historyDividerLabel } from './components/ChatHistoryDivider'
import { ClarifyCard } from './components/ClarifyCard'
import { ContextBar } from './components/ContextBar'
import {
  amountScaleVariantAmounts,
  buildContextChips,
  buildNextStepChips,
  type ChatCardFlight,
  findNewSavedRule,
  hasDuplicateWarning,
} from './components/chatLayout'
import { HandoffCard } from './components/HandoffCard'
import { IntroCard } from './components/IntroCard'
import { LiveAnswerPreview } from './components/LiveAnswerPreview'
import { NextStepBar } from './components/NextStepBar'
import { NoteCard } from './components/NoteCard'
import { ReceiptCard } from './components/ReceiptCard'
import { ReceiptStackCard } from './components/ReceiptStackCard'
import { SuggestionCard } from './components/SuggestionCard'
import {
  type AssistantTurnItemData,
  type AssistantTurnListItem,
  appendedTurnIndexes,
  buildAssistantTurnItems,
  isTurnItemContentEqual,
} from './components/turnStaleness'
import { UserBubble } from './components/UserBubble'
import { livePreviewModel } from './livePreview'
import { buildTriageSnapshot, triageRevisionOf } from './triageSnapshot'
import { type AssistantTurn, useChatSession } from './useChatSession'
import { useReceiptAttachments } from './useReceiptAttachments'

type AssistantNavigation = StackNavigationProp<RootStackParamList, 'Asistente'>

interface HistoryDividerData {
  label: string
  hint?: string
  loading?: boolean
  empty?: boolean
}

type AssistantListTypes = {
  turn: AssistantTurnItemData
  intro: Record<string, never>
  historyDivider: HistoryDividerData
}

const EMPTY_INTRO_DATA: Record<string, never> = {}

const DEEP_LINK_DELAY_MS = 120

const REFERENCE_LABEL: Record<QueryReferenceKind, string> = {
  recall: 'Consulta anterior',
  events: 'Detalle de la consulta',
  compare_previous: 'Comparación con la anterior',
}

function liveNoteCopy(intent: ChatIntent): { title: string; body: string } | null {
  if (intent === 'create_debt') {
    return {
      title: 'Todavía no puedo crear deudas',
      body: 'Usa la pestaña Deudas para registrarla.',
    }
  }
  if (intent === 'create_receivable') {
    return {
      title: 'Todavía no puedo crear cuentas por cobrar',
      body: 'Usa Deudas → Por cobrar para registrarla.',
    }
  }
  if (intent === 'transfer_pockets') {
    return {
      title: 'Falta un dato para transferir',
      body: 'Dime cuánto quieres mover y de qué bolsillo a cuál.',
    }
  }
  return null
}

const TurnRow = memo(function TurnRow({
  turn,
  debts,
  todayISO,
  onUndo,
  onSuggestion,
  onOpenFilter,
  onMarkPaid,
  onMarkReceiptPaid,
  onCollectReceivable,
  onPayDebt,
  onEditReceipt,
  onOpenReceipt,
  onOpenInbox,
  onOpenReceipts,
  stale,
  readOnly = false,
  onRefresh,
  onReceiptEntered,
  onRetryNote,
}: {
  turn: AssistantTurn
  debts: readonly Debt[]
  todayISO: string
  onUndo: (turnId: string) => void
  onSuggestion: (query: QuerySpec, patch: Partial<QuerySpec>) => void
  onOpenFilter: (filter: AnswerFilter) => void
  onMarkPaid: (turnId: string, event: AnswerEvent) => void
  onMarkReceiptPaid: (turnId: string) => void
  onCollectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  onPayDebt: (turnId: string, debtId: string, dateISO: string) => void
  onEditReceipt: (ruleId: string) => void
  onOpenReceipt: (itemId: string) => void
  onOpenInbox: () => void
  onOpenReceipts: () => void
  /** Frozen answer is older than the current store revision. */
  stale: boolean
  /** Archived block: answer and receipt actions are hidden. */
  readOnly?: boolean
  onRefresh: (turnId: string) => void
  onReceiptEntered: (turnId: string) => void
  onRetryNote: (turnId: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const handleReceiptEntered = useCallback(() => {
    onReceiptEntered(turn.id)
  }, [onReceiptEntered, turn.id])
  const answerQuery = turn.kind === 'answer' ? turn.query : null
  const handleSuggestion = useCallback(
    (patch: Partial<QuerySpec>) => {
      if (answerQuery) onSuggestion(answerQuery, patch)
    },
    [answerQuery, onSuggestion],
  )
  const handleMarkPaid = useCallback(
    (event: AnswerEvent) => onMarkPaid(turn.id, event),
    [onMarkPaid, turn.id],
  )
  const handleCollectReceivable = useCallback(
    (row: AnswerReceivableRow) => onCollectReceivable(turn.id, row),
    [onCollectReceivable, turn.id],
  )
  const handlePayDebt = useCallback(
    (debtId: string, dateISO: string) => onPayDebt(turn.id, debtId, dateISO),
    [onPayDebt, turn.id],
  )
  const handleUndo = useCallback(() => onUndo(turn.id), [onUndo, turn.id])
  const handleMarkReceiptPaid = useCallback(
    () => onMarkReceiptPaid(turn.id),
    [onMarkReceiptPaid, turn.id],
  )
  const receiptRuleId = turn.kind === 'receipt' ? turn.receipt.ruleId : undefined
  const handleEditReceipt = useCallback(() => {
    if (receiptRuleId) onEditReceipt(receiptRuleId)
  }, [onEditReceipt, receiptRuleId])
  const handleRefresh = useCallback(() => onRefresh(turn.id), [onRefresh, turn.id])
  const handleRetryNote = useCallback(() => onRetryNote(turn.id), [onRetryNote, turn.id])

  return (
    <View
      layout={{
        paddingHorizontal: spacing.pageMargin,
        paddingBottom: spacing.lg,
      }}
    >
      {turn.kind === 'user' ? <UserBubble text={turn.text} /> : null}
      {turn.kind === 'answer' ? (
        <>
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
          <AnswerCard
            answer={turn.answer}
            debts={debts}
            todayISO={todayISO}
            onSuggestion={readOnly ? undefined : handleSuggestion}
            onOpenFilter={onOpenFilter}
            onMarkPaid={readOnly ? undefined : handleMarkPaid}
            onCollectReceivable={readOnly ? undefined : handleCollectReceivable}
            onPayDebt={readOnly ? undefined : handlePayDebt}
            onOpenInbox={readOnly ? undefined : onOpenInbox}
            onOpenReceipts={readOnly ? undefined : onOpenReceipts}
            onOpenReceipt={readOnly ? undefined : onOpenReceipt}
          />
          {stale && !readOnly ? (
            <Button
              variant="ghost"
              size="sm"
              title="Actualizar respuesta"
              accessibilityLabel="Actualizar respuesta"
              onPress={handleRefresh}
              layout={{ alignSelf: 'flex-start', marginTop: spacing.xs }}
            />
          ) : null}
        </>
      ) : null}
      {turn.kind === 'receipt' ? (
        <ReceiptCard
          receipt={turn.receipt}
          label={turn.label}
          movement={turn.movement}
          undone={turn.undone}
          historical={readOnly || turn.historical === true}
          onUndo={handleUndo}
          onMarkPaid={handleMarkReceiptPaid}
          onEdit={receiptRuleId ? handleEditReceipt : undefined}
          enterFrom={turn.enterFrom}
          onEntered={handleReceiptEntered}
        />
      ) : null}
      {turn.kind === 'note' ? (
        <NoteCard
          tone={turn.tone}
          title={turn.title}
          body={turn.body}
          actionLabel={!readOnly && turn.retryable ? 'Reintentar' : undefined}
          onAction={!readOnly && turn.retryable ? handleRetryNote : undefined}
        />
      ) : null}
      {turn.kind === 'receipts' ? (
        <ReceiptStackCard key={turn.id} itemIds={turn.itemIds} onOpen={onOpenReceipt} />
      ) : null}
    </View>
  )
})

const AssistantTurnList = memo(function AssistantTurnList({
  dataSource,
  renderers,
  anchorItem,
  contentPadding,
  refreshControl,
}: {
  dataSource: ListDataSource<AssistantListTypes>
  renderers: ListRenderers<AssistantListTypes>
  anchorItem?: Pick<ListItem<AssistantListTypes>, 'type' | 'key'> & { alignment?: number }
  contentPadding: { top: number; bottom: number }
  refreshControl: RefreshControl
}) {
  return (
    <View layout={{ flex: 1 }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={96}
        anchorItem={anchorItem}
        contentPadding={contentPadding}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        layout={{ flex: 1 }}
      />
    </View>
  )
})

export function AssistantScreen() {
  const navigation = useNavigation<AssistantNavigation>()
  const { colors, fontScale, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const measuredKeyboard = useKeyboardInset()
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
  const preferences = useFinancialPreferences()
  const projection = useProjection()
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

  // Warm the chat engine after the first paint so the first keystroke does
  // not pay the lexicon/query cold-start cost.
  useEffect(() => afterFirstPaint(() => warmChatEngine(todayISO)), [todayISO])

  const {
    turns,
    input,
    setInput,
    interpretation,
    bankResult,
    topCandidate,
    batchCandidates,
    alternatives,
    canCommit,
    missing,
    localInferring,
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
    markPaid,
    markReceiptPaid,
    collectReceivable,
    payDebt,
    transferFromHandoff,
    dismissPreviewAfterFormSave,
    refreshAnswer,
    undo,
    clear,
    clearReceiptFlight,
    appendReceipts,
    historyEntries,
    historyBlocks,
    loadPreviousHistory,
    resumeHistory,
    clearArchivedHistory,
    inputRef,
    focusInput,
  } = useChatSession({ triage: triageSnapshot, triageRevision })
  const attachments = useReceiptAttachments(appendReceipts)

  const [refreshing, setRefreshing] = useState(false)
  const [historyNotice, setHistoryNotice] = useState<'none' | 'empty'>('none')
  const [focusHistory, setFocusHistory] = useState(false)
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
  const previousTurnCountRef = useRef(turns.length)

  useEffect(() => {
    if (refreshing) setRefreshing(false)
  }, [refreshing])

  // Sending returns the anchor to the newest turn; the loaded history stays
  // above as a read-only record.
  useEffect(() => {
    if (turns.length > previousTurnCountRef.current) setFocusHistory(false)
    previousTurnCountRef.current = turns.length
  }, [turns.length])

  const previewRef = useRef<ViewRef | null>(null)

  // Capture where the preview sits before the turn is appended: the new receipt
  // starts from that point and animates up to its place in the conversation.
  const commitWithFlight = useCallback(
    (candidate?: ChatCandidate) => {
      const frame = previewRef.current?.getFrameInWindow()
      const flight: ChatCardFlight | undefined =
        frame && frame.width > 0 && frame.height > 0 ? { x: frame.x, y: frame.y } : undefined
      commit(candidate, flight)
    },
    [commit],
  )

  const handlePick = useCallback(
    (prompt: string) => {
      setComposerPlaceholder(undefined)
      setFormSavedNote(false)
      setHandoffDestination(undefined)
      setInput(prompt)
      focusInput()
    },
    [focusInput, setInput],
  )

  const handleChangeText = useCallback(
    (text: string) => {
      setComposerPlaceholder(undefined)
      setFormSavedNote(false)
      setHandoffDestination(undefined)
      setInput(text)
    },
    [setInput],
  )

  const loadHistoryFromPull = useCallback(() => {
    setRefreshing(true)
    setFocusHistory(true)
    const loaded = loadPreviousHistory()
    setHistoryNotice(loaded ? 'none' : 'empty')
  }, [loadPreviousHistory])

  const loadHistoryFromMenu = useCallback(() => {
    setFocusHistory(true)
    const loaded = loadPreviousHistory()
    setHistoryNotice(loaded ? 'none' : 'empty')
  }, [loadPreviousHistory])

  const handleClear = useCallback(() => {
    clear()
    setRefreshing(false)
    setHistoryNotice('none')
    setFocusHistory(false)
    setComposerPlaceholder(undefined)
    setFormSavedNote(false)
    formWatchRef.current = null
  }, [clear])

  const showIntro = turns.length === 0 && input.trim() === ''
  // The bloom backs the empty conversation only: once a turn exists the cards
  // own the surface and the extra overdraw buys nothing.
  const glowVisible = turns.length === 0
  const bankActive =
    bankResult !== null &&
    bankResult.status !== 'rejected' &&
    (bankResult.status === 'accepted' || bankResult.observation !== undefined)
  const handoff = interpretation?.parsed.handoff
  useEffect(() => {
    if (!handoff) setHandoffDestination(undefined)
  }, [handoff])
  const handoffTo =
    handoff?.intent === 'transfer_pockets' ? (handoffDestination ?? handoff.prefill.to) : undefined
  const liveNote =
    topCandidate || interpretation?.answer || handoff
      ? null
      : liveNoteCopy(interpretation?.parsed.intent ?? 'unknown')
  const showLive =
    !bankActive &&
    (hasUsefulParse || handoff !== undefined || localOrigin) &&
    interpretation !== null &&
    (topCandidate !== undefined ||
      interpretation.answer !== undefined ||
      handoff !== undefined ||
      liveNote !== null)
  const latestTurn = turns[turns.length - 1]
  const paymentReminders = reminders.filter((reminder) => reminder.kind === 'payment_due')
  const paymentReminder =
    paymentReminders.find((reminder) => reminder.dateISO === todayISO) ??
    [...paymentReminders]
      .filter((reminder) => reminder.dateISO >= todayISO)
      .sort((a, b) => (a.dateISO < b.dateISO ? -1 : 1))[0] ??
    paymentReminders[0]
  const nextCommitment = [...commitments]
    .filter(
      (commitment) =>
        commitment.direction === 'out' &&
        commitment.status !== 'paid' &&
        commitment.dateISO >= todayISO,
    )
    .sort((a, b) => (a.dateISO < b.dateISO ? -1 : 1))[0]
  const paymentLabel =
    paymentReminder?.title ??
    (nextCommitment
      ? nextCommitment.dateISO === todayISO
        ? `Hoy pagas ${nextCommitment.title}`
        : `Próximo pago: ${nextCommitment.title}`
      : undefined)
  const contextChips = buildContextChips({
    paymentLabel,
    pendingReceipts: openReceipts,
    pendingInbox,
  })
  const nextStepChips = buildNextStepChips(
    latestTurn
      ? {
          turnKind: latestTurn.kind,
          undoKind: latestTurn.kind === 'receipt' ? latestTurn.receipt.undo.kind : undefined,
          queryKind: latestTurn.kind === 'answer' ? latestTurn.query.kind : undefined,
          answerKind: latestTurn.kind === 'answer' ? latestTurn.answer.kind : undefined,
        }
      : undefined,
  )
  const liveAnswer = interpretation?.answer
  const liveQuery = interpretation?.query
  const livePreview = useMemo(
    () => (liveAnswer ? livePreviewModel(liveAnswer) : null),
    [liveAnswer],
  )
  const historyItems = useMemo<ListItem<AssistantListTypes>[]>(() => {
    const items: ListItem<AssistantListTypes>[] = []
    if (refreshing) {
      items.push({
        key: 'history-loading',
        type: 'historyDivider',
        data: { label: 'Buscando mensajes anteriores…', loading: true },
      })
    } else if (historyNotice === 'empty') {
      const hasLoadedBlocks = historyBlocks.length > 0
      items.push({
        key: 'history-empty',
        type: 'historyDivider',
        data: {
          label: hasLoadedBlocks
            ? 'No hay más mensajes anteriores'
            : 'Aún no hay mensajes anteriores',
          empty: true,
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
        data: { label: historyDividerLabel(block.updatedAtISO, todayISO) },
      })
    }
    return items
  }, [historyBlocks, historyNotice, refreshing, stateRevision, todayISO, triageRevision])

  const firstHistoryItem = historyItems[0]

  const [dataSource] = useState(() =>
    createListDataSource<AssistantListTypes>({
      isContentEqualByType: {
        turn: (oldItem, newItem) => isTurnItemContentEqual(oldItem.data, newItem.data),
        intro: () => true,
        historyDivider: (oldItem, newItem) =>
          oldItem.data.label === newItem.data.label &&
          oldItem.data.hint === newItem.data.hint &&
          oldItem.data.loading === newItem.data.loading &&
          oldItem.data.empty === newItem.data.empty,
      },
    }),
  )
  const listItems = useMemo<ListItem<AssistantListTypes>[]>(() => {
    const items: ListItem<AssistantListTypes>[] = [...historyItems]
    if (showIntro) items.push({ key: 'intro', type: 'intro', data: EMPTY_INTRO_DATA })
    items.push(...buildAssistantTurnItems(turns, stateRevision, false, triageRevision))
    return items
  }, [historyItems, showIntro, turns, stateRevision, triageRevision])

  const previousItemsRef = useRef<readonly ListItem<AssistantListTypes>[]>([])
  useLayoutEffect(() => {
    const previous = previousItemsRef.current
    if (previous.length === 0) {
      dataSource.replaceData(listItems, false)
      previousItemsRef.current = listItems
      return
    }
    const previousTurns = previous.filter(
      (item): item is AssistantTurnListItem => item.type === 'turn',
    )
    const nextTurns = listItems.filter(
      (item): item is AssistantTurnListItem => item.type === 'turn',
    )
    if (previousTurns.length === previous.length && nextTurns.length === listItems.length) {
      const appended = appendedTurnIndexes(previousTurns, nextTurns)
      if (appended !== null) {
        for (const index of appended) dataSource.insertItem(index, listItems[index]!)
        previousItemsRef.current = listItems
        return
      }
    }
    dataSource.replaceData(listItems, true)
    previousItemsRef.current = listItems
  }, [dataSource, listItems])

  const openFilter = useCallback(
    (filter: AnswerFilter) => {
      // NitroUI ignores nested navigation while the assistant modal is shown:
      // close it first, then switch tabs with the nested payload.
      navigation.goBack()
      setTimeout(() => {
        const navigateNested = navigation.navigate as unknown as (
          name: string,
          params: unknown,
        ) => void
        markExplicitSubPageNavigation()
        navigateNested('MainTabs', {
          screen: 'PlanTab',
          params: {
            screen: 'LineaTemporalHome',
            params: {
              ...answerFilterToTimelineParams(filter),
              linkId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            },
          },
        })
      }, DEEP_LINK_DELAY_MS)
    },
    [navigation],
  )

  const openMovementEdit = useCallback(
    (ruleId: string) => {
      navigation.navigate('MovimientoFormSheet', { ruleId })
    },
    [navigation],
  )

  const openReceipt = useCallback(
    (itemId: string) => {
      navigation.navigate('ComprobanteReviewSheet', { itemId })
    },
    [navigation],
  )

  const openInbox = useCallback(() => {
    navigation.navigate('BandejaSheet')
  }, [navigation])

  const openComprobantes = useCallback(() => {
    navigation.navigate('Comprobantes')
  }, [navigation])

  const handleSuggestion = useCallback(
    (query: QuerySpec, patch: Partial<QuerySpec>) => respond(patch, query),
    [respond],
  )

  const renderers = useMemo<ListRenderers<AssistantListTypes>>(
    () => ({
      turn: ({ item }) => (
        <TurnRow
          turn={item.data.turn}
          debts={state.debts}
          todayISO={todayISO}
          stale={item.data.stale}
          readOnly={item.data.readOnly === true}
          onUndo={undo}
          onSuggestion={handleSuggestion}
          onOpenFilter={openFilter}
          onMarkPaid={markPaid}
          onMarkReceiptPaid={markReceiptPaid}
          onCollectReceivable={collectReceivable}
          onPayDebt={payDebt}
          onEditReceipt={openMovementEdit}
          onOpenReceipt={openReceipt}
          onOpenInbox={openInbox}
          onOpenReceipts={openComprobantes}
          onRefresh={refreshAnswer}
          onReceiptEntered={clearReceiptFlight}
          onRetryNote={retryNote}
        />
      ),
      intro: () => (
        <View layout={{ paddingHorizontal: spacing.pageMargin, paddingBottom: spacing.lg }}>
          <IntroCard onPick={handlePick} />
        </View>
      ),
      historyDivider: ({ item }) => (
        <ChatHistoryDivider
          label={item.data.label}
          hint={item.data.hint}
          loading={item.data.loading === true}
          empty={item.data.empty === true}
        />
      ),
    }),
    [
      collectReceivable,
      handlePick,
      handleSuggestion,
      markPaid,
      markReceiptPaid,
      openFilter,
      clearReceiptFlight,
      openMovementEdit,
      openReceipt,
      payDebt,
      refreshAnswer,
      retryNote,
      spacing.lg,
      spacing.pageMargin,
      state.debts,
      todayISO,
      undo,
    ],
  )

  const anchorItem = useMemo(() => {
    if (focusHistory && firstHistoryItem) {
      return { type: firstHistoryItem.type, key: firstHistoryItem.key, alignment: 0 }
    }
    if (latestTurn) {
      return { type: 'turn' as const, key: latestTurn.id, alignment: 1 }
    }
    return undefined
  }, [firstHistoryItem, focusHistory, latestTurn])
  const bottomPadding =
    keyboardInset > 0
      ? keyboardInset + Math.max(insets.bottom, spacing.lg) + spacing.sm
      : keyboardOpen
        ? Math.max(insets.bottom, spacing.lg) + spacing.md
        : Math.max(insets.bottom, spacing.md)
  // Bottom reserve for the live dock, per visible state, so the list padding
  // tracks the compact preview heights instead of one flat allowance. The
  // full clarify/comparison cards keep the generous reserve: they are
  // interactive and out of scope for compaction.
  const livePreviewReserve = (() => {
    if (!showLive) return 0
    const scale = fontScale > 0 ? fontScale : 1
    if (batchCandidates.length >= 2) {
      // Header row (44) + gap (4) + carousel track.
      return 48 + batchCarouselHeight(batchCandidates, scale, true)
    }
    if (topCandidate) {
      const registerOnly =
        canCommit &&
        topCandidate.intent === 'create_movement' &&
        topCandidate.registrationMode === 'register_and_pay'
      const amountChips = amountScaleVariantAmounts(topCandidate.draft).length > 1
      const duplicate = hasDuplicateWarning(topCandidate)
      // Amount chips plus «Solo registrar» can wrap the actions row to two.
      const actionRows =
        registerOnly && amountChips ? 2 : registerOnly || amountChips || duplicate ? 1 : 0
      const hasCandidateWarning =
        topCandidate.intent === 'create_movement' && topCandidate.warning !== undefined
      // The safe-to-spend pill computes inside the card from the available
      // amount (defined below); any expense with an amount can grow it, so
      // reserve the pill row for those instead of under-reserving.
      const mayShowSafeWarning =
        topCandidate.intent === 'create_movement' &&
        topCandidate.draft.kind === 'expense' &&
        topCandidate.draft.amount !== undefined
      const base =
        92 +
        actionRows * 48 +
        (!canCommit ? 20 : 0) +
        (hasCandidateWarning || mayShowSafeWarning ? 30 : 0)
      return Math.ceil(base * scale)
    }
    if (liveAnswer) return Math.ceil((livePreview ? 84 : 196) * scale)
    if (handoff) return Math.ceil(196 * scale)
    if (liveNote) return Math.ceil(116 * scale)
    return Math.ceil(196 * scale)
  })()
  const hasFloatingChips =
    input.trim() === '' && !showLive && (contextChips.length > 0 || nextStepChips.length > 0)
  const floatingChipRows =
    (input.trim() === '' && !showLive && nextStepChips.length > 0 ? 1 : 0) +
    (input.trim() === '' && !showLive && contextChips.length > 0 ? 1 : 0)
  // The dock also adds its own top padding and the gap above the composer;
  // both count towards the space the last turn must stay clear of.
  const floatingDockHeight =
    bottomPadding +
    68 +
    floatingChipRows * 48 +
    livePreviewReserve +
    (gateNotice ? Math.ceil(84 * (fontScale > 0 ? fontScale : 1)) : 0) +
    (showLive ? spacing.sm * 2 : 0) +
    (hasFloatingChips ? 8 : 0)
  const listContentPadding = useMemo(
    () => ({
      top: getFloatingHeaderContentOffset(insets.top),
      bottom: floatingDockHeight,
    }),
    [floatingDockHeight, insets.top],
  )
  // Blend the native spinner with the canvas: the themed history icon in the
  // divider is the visible pull indicator. On Android the SwipeRefreshLayout
  // draws a white circle that cannot be recolored from JS, so push it
  // offscreen; the pull gesture still works.
  const refreshControl = useMemo<RefreshControl>(
    () => ({
      onRefresh: loadHistoryFromPull,
      refreshing,
      tintColor: colors.background,
      progressViewOffset: Platform.OS === 'android' ? -80 : 0,
    }),
    [colors.background, loadHistoryFromPull, refreshing],
  )

  const pockets = useMemo(() => activePockets(state), [state])

  const payCycle = useMemo(
    () => resolvePayCycle(state, preferences.payCycleDays, todayISO),
    [preferences.payCycleDays, state, todayISO],
  )
  const safeToSpend = useMemo(
    () =>
      computeSafeToSpend({
        state,
        events: projection.timelineEvents,
        goals: state.goals ?? [],
        cycle: payCycle,
        todayISO,
        commitments,
      }),
    [commitments, payCycle, projection, state, todayISO],
  )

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
    const draft =
      !foreignCurrency && topCandidate?.intent === 'create_movement'
        ? topCandidate.draft
        : undefined
    // Remember the rules that existed before opening: a matching new rule on
    // return means the form already registered this movement (Q5).
    formWatchRef.current = draft
      ? { draft: { ...draft }, knownRuleIds: new Set(state.rules.map((rule) => rule.id)) }
      : null
    navigation.navigate('MovimientoFormSheet', draft ? { draft } : {})
  }, [foreignCurrency, navigation, state.rules, topCandidate])

  const openHandoff = useCallback(
    (next: ChatHandoff) => {
      setInput('')
      if (next.intent === 'create_debt') {
        navigation.navigate('DeudaFormSheet', { prefill: next.prefill })
        return
      }
      if (next.intent === 'create_receivable') {
        navigation.navigate('PorCobrarFormSheet', { prefill: next.prefill })
        return
      }
      navigation.navigate('TransferirBolsillosSheet', { prefill: next.prefill })
    },
    [navigation, setInput],
  )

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
      if (handoff.intent === 'transfer_pockets') {
        const to = handoffDestination ?? handoff.prefill.to
        if (to === undefined) {
          openHandoff(handoff)
        } else {
          transferFromHandoff({ ...handoff.prefill, to })
        }
      } else {
        openHandoff(handoff)
      }
      return
    }
    commitWithFlight()
  }, [
    bankActive,
    commitWithFlight,
    handoff,
    handoffDestination,
    openHandoff,
    topCandidate,
    transferFromHandoff,
  ])

  const localModel = useLocalModel()
  const localFallbackReady = localModel.enabled && localModel.status.installed
  // Warm the on-device model once per visit so the first fallback send pays
  // mmap+prefill here (after first paint cost already paid) instead of
  // inside the user's first inference.
  const warmupRequestedRef = useRef(false)
  useEffect(() => {
    if (warmupRequestedRef.current) return
    if (localModel.enabled && localModel.status.installed && !localModel.status.loaded) {
      warmupRequestedRef.current = true
      void localModel.warmup().then((ok) => {
        if (!ok) warmupRequestedRef.current = false
      })
    }
  }, [localModel])
  // Foreign currency blocks registration (candidate/handoff), not queries.
  const foreignBlocksSend = foreignCurrency && (topCandidate !== undefined || handoff !== undefined)
  const sendDisabled =
    localInferring ||
    foreignBlocksSend ||
    input.trim().length === 0 ||
    bankActive ||
    (!localFallbackReady && topCandidate !== undefined && !canCommit)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      {glowVisible ? <AssistantGlow /> : null}

      <AssistantTurnList
        dataSource={dataSource}
        renderers={renderers}
        anchorItem={anchorItem}
        contentPadding={listContentPadding}
        refreshControl={refreshControl}
      />

      {!glowVisible ? (
        <View
          isUserInteractionEnabled={false}
          layout={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            height: bottomPadding + 96 + floatingChipRows * 48,
          }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: [
                `${colors.background}00`,
                `${colors.background}CC`,
                `${colors.background}FA`,
              ],
              locations: [0, 0.55, 1],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
      ) : null}

      <View
        layout={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.sm,
          paddingBottom: bottomPadding,
          gap: spacing.xs,
        }}
      >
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

        {showLive && !foreignBlocksSend && batchCandidates.length >= 2 ? (
          <EnteringView>
            <BatchSuggestionCard
              onPickAmount={pickAmount}
              candidates={batchCandidates}
              todayISO={todayISO}
              pockets={pockets}
              viewRef={previewRef}
              onCommitAll={(effective) =>
                commitBatch([...effective], {
                  answer: interpretation?.answer,
                  query: interpretation?.query,
                })
              }
              onCommitOne={(candidate) => commitWithFlight(candidate)}
              onCommitOneOnly={(candidate) => {
                if (candidate.intent === 'create_movement') {
                  commitWithFlight({ ...candidate, registrationMode: 'register' })
                }
              }}
            />
          </EnteringView>
        ) : showLive && !foreignBlocksSend && topCandidate ? (
          <EnteringView>
            <View layout={{ gap: spacing.xs }}>
              <SuggestionCard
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

        {showLive &&
        !foreignBlocksSend &&
        !topCandidate &&
        interpretation?.answer === undefined &&
        interpretation?.parsed.intent === 'create_movement' ? (
          <ClarifyCard missing={missing} onOpenForm={openForm} onPickOption={handleClarifyPick} />
        ) : null}

        {showLive && !foreignBlocksSend && !topCandidate && handoff ? (
          <EnteringView>
            <HandoffCard
              handoff={handoff}
              onOpen={() => openHandoff(handoff)}
              onConfirm={
                handoff.intent === 'transfer_pockets' && handoffTo !== undefined
                  ? () => transferFromHandoff({ ...handoff.prefill, to: handoffTo })
                  : undefined
              }
              confirmLabel={handoff.intent === 'transfer_pockets' ? 'Transferir ahora' : undefined}
              pockets={pockets}
              destinationPocketId={handoffDestination}
              onSelectDestination={(pocketId) => setHandoffDestination(pocketId)}
            />
          </EnteringView>
        ) : null}

        {showLive && !topCandidate && liveAnswer ? (
          <EnteringView>
            {livePreview ? (
              <LiveAnswerPreview answer={liveAnswer} />
            ) : (
              <AnswerCard
                answer={liveAnswer}
                onSuggestion={(patch) => (liveQuery ? respond(patch, liveQuery) : respond(patch))}
              />
            )}
          </EnteringView>
        ) : null}

        {showLive && liveNote ? (
          <NoteCard tone="neutral" title={liveNote.title} body={liveNote.body} />
        ) : null}

        {gateNotice ? (
          <NoteCard tone="warning" title={gateNotice.title} body={gateNotice.body} />
        ) : null}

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

        {input.trim() === '' && !showLive && nextStepChips.length > 0 ? (
          <NextStepBar chips={nextStepChips} onPick={handlePick} />
        ) : null}

        {input.trim() === '' && !showLive ? (
          <ContextBar chips={contextChips} onPick={handlePick} />
        ) : null}

        <ChatComposer
          value={input}
          onChangeText={handleChangeText}
          onSend={handleSend}
          placeholder={composerPlaceholder}
          onOpenForm={openForm}
          onLoadHistory={loadHistoryFromMenu}
          onClear={handleClear}
          onScanReceipt={attachments.scanReceipt}
          onPasteImage={attachments.pasteImage}
          onPickImages={attachments.pickImages}
          attachmentsBusy={attachments.busy}
          attachmentHint={attachments.hint}
          inferring={localInferring}
          sendDisabled={sendDisabled}
          inputRef={inputRef}
        />
      </View>

      <ChatHeader
        onClose={() => navigation.goBack()}
        onNew={handleClear}
        canReset={turns.length > 0 || input.trim() !== ''}
        archivedCount={historyEntries.length}
        onOpenHistory={() =>
          navigation.navigate('HistorialAsistenteSheet', {
            entries: historyEntries,
            onResume: resumeHistory,
            onClearAll: clearArchivedHistory,
          })
        }
      />
    </View>
  )
}
