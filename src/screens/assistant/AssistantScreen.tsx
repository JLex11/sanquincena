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
  EXECUTION_SCORE_THRESHOLD,
  type MovementDraft,
} from '../../domain/chat/types'
import { resolvePayCycle } from '../../domain/payCycle'
import { activePockets } from '../../domain/pockets'
import { hasActiveRecurringRuleMatch } from '../../domain/recurrence/suggest'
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
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { answerFilterToTimelineParams } from './assistantFilterLink'
import { type ClarifyChipOption, clarifySlotPlaceholder } from './chatSessionCopy'
import { AlternativeChip } from './components/AlternativeChip'
import { AssistantGlow } from './components/AssistantGlow'
import { AnswerCard } from './components/answer'
import { BankMessageCard } from './components/BankMessageCard'
import { BatchSuggestionCard } from './components/BatchSuggestionCard'
import { ChatComposer } from './components/ChatComposer'
import { ChatHeader } from './components/ChatHeader'
import { ChatHistoryDivider, historyDividerLabel } from './components/ChatHistoryDivider'
import { ClarifyCard } from './components/ClarifyCard'
import { ContextBar } from './components/ContextBar'
import {
  buildContextChips,
  buildNextStepChips,
  type ChatCardFlight,
  candidateIdentity,
  findNewSavedRule,
  rankCategories,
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
        <NoteCard tone={turn.tone} title={turn.title} body={turn.body} />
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
  const { colors, spacing, typography } = useTheme()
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
    hasUsefulParse,
    commit,
    commitBatch,
    respond,
    markPaid,
    markReceiptPaid,
    collectReceivable,
    payDebt,
    transferFromHandoff,
    setInlineOverrideForCandidate,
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
  const { matchDraft, draftFor } = useRecurrence()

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
    (hasUsefulParse || handoff !== undefined) &&
    interpretation !== null &&
    (topCandidate !== undefined ||
      interpretation.answer !== undefined ||
      handoff !== undefined ||
      liveNote !== null)
  const executableAlternatives = alternatives.filter(
    (candidate) => candidate.score >= EXECUTION_SCORE_THRESHOLD && candidate.missing.length === 0,
  )
  const alternativesKey = executableAlternatives.map(candidateIdentity).join('|')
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
  const hasFloatingChips =
    input.trim() === '' && !showLive && (contextChips.length > 0 || nextStepChips.length > 0)
  const floatingChipRows =
    (input.trim() === '' && !showLive && nextStepChips.length > 0 ? 1 : 0) +
    (input.trim() === '' && !showLive && contextChips.length > 0 ? 1 : 0)
  const floatingDockHeight =
    bottomPadding + 68 + floatingChipRows * 56 + (showLive ? 196 : 0) + (hasFloatingChips ? 8 : 0)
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

  const editorCategories = useMemo<readonly string[]>(() => {
    if (topCandidate?.intent !== 'create_movement') return []
    const kind = topCandidate.draft.kind
    const entries: { category: string; kind: typeof kind }[] = [
      ...state.rules.map((rule) => ({ category: rule.category, kind: rule.kind })),
      ...(state.ledger ?? [])
        .filter((entry) => entry.amount !== 0)
        .map((entry) => ({
          category: entry.category,
          kind: (entry.amount > 0 ? 'income' : 'expense') as typeof kind,
        })),
    ]
    return rankCategories(entries, kind, 6)
  }, [state, topCandidate])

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

  const recurrenceMatch = useMemo(() => {
    if (topCandidate?.intent !== 'create_movement') return null
    const draft = topCandidate.draft
    const title = draft.title?.trim()
    if (!title || title.length < 3) return null
    if (hasActiveRecurringRuleMatch(state.rules, { title, kind: draft.kind })) return null
    return (
      matchDraft({
        title,
        kind: draft.kind,
        amount: draft.amount,
        category: draft.category,
        pocketId: draft.pocketId,
      })[0] ?? null
    )
  }, [matchDraft, state.rules, topCandidate])

  const openForm = useCallback(() => {
    const draft = topCandidate?.intent === 'create_movement' ? topCandidate.draft : undefined
    // Remember the rules that existed before opening: a matching new rule on
    // return means the form already registered this movement (Q5).
    formWatchRef.current = draft
      ? { draft: { ...draft }, knownRuleIds: new Set(state.rules.map((rule) => rule.id)) }
      : null
    navigation.navigate('MovimientoFormSheet', draft ? { draft } : {})
  }, [navigation, state.rules, topCandidate])

  const openRecurrenceForm = useCallback(() => {
    if (recurrenceMatch === null) return
    setInput('')
    navigation.navigate('MovimientoFormSheet', {
      draft: draftFor(recurrenceMatch.pattern),
      recurrencePatternKey: recurrenceMatch.pattern.key,
    })
  }, [draftFor, navigation, recurrenceMatch, setInput])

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
  const sendDisabled =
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
          gap: spacing.sm,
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

        {showLive && batchCandidates.length >= 2 ? (
          <EnteringView>
            <BatchSuggestionCard
              candidates={batchCandidates}
              todayISO={todayISO}
              pockets={pockets}
              viewRef={previewRef}
              onCommitAll={() =>
                commitBatch(batchCandidates, {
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
              onEditOne={(candidate) =>
                navigation.navigate('MovimientoFormSheet', { draft: candidate.draft })
              }
            />
          </EnteringView>
        ) : showLive && topCandidate ? (
          <EnteringView>
            <View layout={{ gap: spacing.xs }}>
              <SuggestionCard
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
                onUseRecurrence={recurrenceMatch !== null ? openRecurrenceForm : undefined}
                onEdit={
                  topCandidate.intent === 'create_movement' && canCommit ? openForm : undefined
                }
                onOpenForm={missing.length > 0 ? openForm : undefined}
                categories={editorCategories}
                availableToSpend={safeToSpend.available}
                onAdjustOverride={
                  topCandidate.intent === 'create_movement'
                    ? (candidate, override) => setInlineOverrideForCandidate(candidate, override)
                    : undefined
                }
              />
            </View>
          </EnteringView>
        ) : null}

        {showLive &&
        !topCandidate &&
        interpretation?.answer === undefined &&
        interpretation?.parsed.intent === 'create_movement' ? (
          <ClarifyCard missing={missing} onOpenForm={openForm} onPickOption={handleClarifyPick} />
        ) : null}

        {showLive && !topCandidate && handoff ? (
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
              <LiveAnswerPreview
                answer={liveAnswer}
                compact={keyboardOpen}
                onRespond={() => respond(undefined, liveQuery)}
              />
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

        {showLive && executableAlternatives.length > 0 ? (
          <EnteringView key={alternativesKey}>
            <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {executableAlternatives.map((candidate) => (
                <AlternativeChip
                  key={candidateIdentity(candidate)}
                  candidate={candidate}
                  onPress={() => commit(candidate)}
                />
              ))}
            </View>
          </EnteringView>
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
