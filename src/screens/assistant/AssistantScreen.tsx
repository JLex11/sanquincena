import { Platform } from 'nitro-ui-core'
import { useNavigation, useRoute } from 'nitro-ui-navigation'
import {
  createListDataSource,
  List,
  type ListDataSource,
  type ListItem,
  type ListRenderers,
  type RefreshControl,
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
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
import { warmChatEngine } from '../../domain/chat/interpret'
import type {
  AnswerEvent,
  AnswerFilter,
  AnswerReceivableRow,
  QueryReferenceKind,
  QuerySpec,
  ToolReview,
  ToolTopic,
} from '../../domain/chat/query/types'
import type { ChatHistoryEntry } from '../../domain/chat/session'
import type {
  ChatCandidate,
  ChatHandoff,
  ChatIntent,
  ChatSlot,
  MovementDraft,
} from '../../domain/chat/types'
import { activePockets, OPERATING_POCKET_ID } from '../../domain/pockets'
import type { Debt, PocketId } from '../../domain/types'
import { hapticImpact, hapticSelection } from '../../native/haptics'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  AssistantStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { afterFirstPaint } from '../../state/afterFirstPaint'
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
import { useReceipts } from '../../state/ReceiptStore'
import { useTheme } from '../../theme/tokens'
import { answerFilterToTimelineParams } from './assistantFilterLink'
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
import { ContextBar } from './components/ContextBar'
import { ConversationHistoryPanel } from './components/ConversationHistorySheet'
import {
  buildContextChips,
  buildNextStepChips,
  CHAT_BUTTON_SIZE,
  type ChatCardFlight,
  type ContextChip,
  conversationAnchor,
  conversationGeometry,
  findNewSavedRule,
  introColumns,
  previewHeight,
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

const toolLabels: Record<ToolTopic, string> = {
  overtime: 'Calcular horas extra',
  net_salary: 'Ver salario neto',
  settlement: 'Calcular liquidación',
  vacation: 'Ver vacaciones',
  severance: 'Ver prestaciones',
  severance_interest: 'Ver prestaciones',
  goal_create: 'Ver metas',
  goal_edit: 'Ver metas',
  allocation: 'Repartir ingreso',
  card: 'Ver deudas y tarjetas',
  prepayment: 'Ver deudas',
  debt_plan: 'Ver plan de pago',
  credit: 'Simular crédito',
  scenario: 'Abrir simulador',
  closing: 'Ir a Hoy',
  floor: 'Revisar colchón',
  subscriptions: 'Ver suscripciones',
  recurring: 'Ver ingresos y gastos',
}
const toolScreens = {
  card: ['PlanTab', 'DeudasHome'],
  prepayment: ['PlanTab', 'DeudasHome'],
  debt_plan: ['PlanTab', 'DeudaPlanSheet'],
  credit: ['PlanTab', 'CreditSimulatorSheet'],
  scenario: ['PlanTab', 'WhatIfSheet'],
  closing: ['HoyTab', 'HoyHome'],
  floor: ['PlanTab', 'EditarPisoSheet'],
  subscriptions: ['PlataTab', 'ControlSheet'],
  recurring: ['PlataTab', 'MovimientosHome'],
} as const

interface HistoryDividerData {
  label: string
  hint?: string
  empty?: boolean
  beforeIntro: boolean
}

type AssistantListTypes = {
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
  onOpenFilter,
  onOpenSavings,
  onOpenTool,
  onOpenTabRoute,
  onMarkPaid,
  onMarkReceiptPaid,
  onCollectReceivable,
  onUndoReceivable,
  onPayDebt,
  onUndoDebtPayment,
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
  onSuggestion: (turnId: string, patch: Partial<QuerySpec>) => void
  onOpenFilter: (filter: AnswerFilter) => void
  onOpenSavings: (page: 'MiMotoHome' | 'MetasHome') => void
  onOpenTool: (topic: ToolTopic, review?: ToolReview) => void
  onOpenTabRoute: (
    tab: 'HoyTab' | 'PlanTab' | 'PlataTab',
    screen:
      | 'HoyHome'
      | 'PlanHome'
      | 'DeudasHome'
      | 'DeudaPlanSheet'
      | 'WhatIfSheet'
      | 'MovimientosHome',
  ) => void
  onMarkPaid: (turnId: string, event: AnswerEvent) => void
  onMarkReceiptPaid: (turnId: string) => void
  onCollectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  onUndoReceivable: (turnId: string, receivableId: string) => void
  onPayDebt: (turnId: string, debtId: string, dateISO: string) => void
  onUndoDebtPayment: (turnId: string) => void
  onEditReceipt: (ruleId: string, occurrenceKey?: string) => void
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
  const review =
    turn.kind === 'answer' && (turn.answer.kind === 'metric' || turn.answer.kind === 'clarify')
      ? turn.answer.review
      : undefined
  const topic = answerQuery?.topic
  const toolTitle =
    review?.kind === 'goal'
      ? review.goalId
        ? 'Revisar cambios'
        : 'Revisar nueva meta'
      : review?.kind === 'allocation'
        ? 'Revisar reparto'
        : topic
          ? toolLabels[topic]
          : undefined
  const handleSuggestion = useCallback(
    (patch: Partial<QuerySpec>) => onSuggestion(turn.id, patch),
    [turn.id, onSuggestion],
  )
  const handleMarkPaid = useCallback(
    (event: AnswerEvent) => onMarkPaid(turn.id, event),
    [onMarkPaid, turn.id],
  )
  const handleCollectReceivable = useCallback(
    (row: AnswerReceivableRow) => onCollectReceivable(turn.id, row),
    [onCollectReceivable, turn.id],
  )
  const handleUndoReceivable = useCallback(
    (receivableId: string) => onUndoReceivable(turn.id, receivableId),
    [onUndoReceivable, turn.id],
  )
  const handlePayDebt = useCallback(
    (debtId: string, dateISO: string) => onPayDebt(turn.id, debtId, dateISO),
    [onPayDebt, turn.id],
  )
  const handleUndoDebtPayment = useCallback(
    () => onUndoDebtPayment(turn.id),
    [onUndoDebtPayment, turn.id],
  )
  const handleUndo = useCallback(() => onUndo(turn.id), [onUndo, turn.id])
  const handleMarkReceiptPaid = useCallback(
    () => onMarkReceiptPaid(turn.id),
    [onMarkReceiptPaid, turn.id],
  )
  const handleRefresh = useCallback(() => onRefresh(turn.id), [onRefresh, turn.id])
  const handleRetryNote = useCallback(() => onRetryNote(turn.id), [onRetryNote, turn.id])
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
          <View layout={{ gap: spacing.sm }}>
            <Icon
              name="sparkle"
              layout={{ width: 22, height: 22 }}
              style={{ tintColor: colors.primary }}
            />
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
                    onSuggestion={readOnly ? undefined : handleSuggestion}
                    onOpenFilter={
                      turn.query.kind === 'goals' ||
                      turn.query.kind === 'vehicle' ||
                      turn.query.kind === 'tool'
                        ? undefined
                        : onOpenFilter
                    }
                    onMarkPaid={readOnly ? undefined : handleMarkPaid}
                    inlinePaidKeys={readOnly ? undefined : turn.inlinePaid}
                    onCollectReceivable={readOnly ? undefined : handleCollectReceivable}
                    inlineCollections={readOnly ? undefined : turn.inlineCollections}
                    onUndoReceivable={readOnly ? undefined : handleUndoReceivable}
                    onPayDebt={readOnly ? undefined : handlePayDebt}
                    inlineDebtPayment={readOnly ? undefined : turn.inlineDebtPayment}
                    onUndoDebtPayment={readOnly ? undefined : handleUndoDebtPayment}
                    onOpenInbox={readOnly ? undefined : onOpenInbox}
                    onOpenReceipts={readOnly ? undefined : onOpenReceipts}
                    onOpenReceipt={readOnly ? undefined : onOpenReceipt}
                  />
                </AnswerTransition>
              </AnswerPulseContext.Provider>
              {!readOnly && topic && toolTitle && !stale ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title={toolTitle}
                  onPress={() => onOpenTool(topic, review)}
                />
              ) : null}
              {!readOnly && (turn.query.kind === 'vehicle' || turn.query.kind === 'goals') ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title={turn.query.kind === 'vehicle' ? 'Ver Mi moto' : 'Ver metas'}
                  onPress={() =>
                    onOpenSavings(turn.query.kind === 'vehicle' ? 'MiMotoHome' : 'MetasHome')
                  }
                />
              ) : null}
              {!readOnly && !topic && turn.answer.kind === 'debts' ? (
                <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Ver deudas"
                    accessibilityLabel="Ver deudas y tarjetas"
                    onPress={() => onOpenTabRoute('PlanTab', 'DeudasHome')}
                  />
                  {turn.answer.rows.some(
                    (row) => Number.isFinite(row.balance) && row.balance > 0,
                  ) ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Abrir plan de pago"
                      accessibilityLabel="Abrir plan de pago de deudas"
                      onPress={() => onOpenTabRoute('PlanTab', 'DeudaPlanSheet')}
                    />
                  ) : null}
                </View>
              ) : null}
              {!readOnly && !topic && turn.answer.kind === 'receivables' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Ver por cobrar"
                  accessibilityLabel="Ver cuentas por cobrar"
                  onPress={() => onOpenTabRoute('PlanTab', 'DeudasHome')}
                  layout={{ alignSelf: 'flex-start' }}
                />
              ) : null}
              {!readOnly && !topic && turn.answer.kind === 'projection' ? (
                <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Simular un cambio"
                    accessibilityLabel="Simular un cambio en el saldo proyectado"
                    onPress={() => onOpenTabRoute('PlanTab', 'WhatIfSheet')}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Ver en Plan"
                    accessibilityLabel="Ver proyección en Plan"
                    onPress={() => onOpenTabRoute('PlanTab', 'PlanHome')}
                  />
                </View>
              ) : null}
              {!readOnly &&
              !topic &&
              turn.answer.kind === 'metric' &&
              turn.answer.detail?.kind === 'balance' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Ver bolsillos"
                  accessibilityLabel="Ver saldos y bolsillos en Plata"
                  onPress={() => onOpenTabRoute('PlataTab', 'MovimientosHome')}
                  layout={{ alignSelf: 'flex-start' }}
                />
              ) : null}
              {!readOnly &&
              !topic &&
              turn.answer.kind === 'metric' &&
              turn.answer.detail?.kind === 'available' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Ir a Hoy"
                  accessibilityLabel="Ver disponible en Hoy"
                  onPress={() => onOpenTabRoute('HoyTab', 'HoyHome')}
                  layout={{ alignSelf: 'flex-start' }}
                />
              ) : null}
              {!readOnly &&
              !topic &&
              turn.answer.kind === 'metric' &&
              turn.answer.detail?.kind === 'briefing' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Ir a Hoy"
                  accessibilityLabel="Ver resumen del período en Hoy"
                  onPress={() => onOpenTabRoute('HoyTab', 'HoyHome')}
                  layout={{ alignSelf: 'flex-start' }}
                />
              ) : null}
              {!readOnly &&
              !topic &&
              turn.answer.kind === 'metric' &&
              turn.answer.detail?.kind === 'simulation' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  title="Abrir simulador"
                  accessibilityLabel="Abrir simulador de escenarios"
                  onPress={() => onOpenTabRoute('PlanTab', 'WhatIfSheet')}
                  layout={{ alignSelf: 'flex-start' }}
                />
              ) : null}
            </View>
          </View>
        </>
      ) : null}
      {turn.kind === 'receipt' ? (
        receiptFlewIn ? (
          receiptCard
        ) : (
          <EnteringView>{receiptCard}</EnteringView>
        )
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
        <ReceiptStackCard
          key={turn.id}
          itemIds={turn.itemIds}
          onOpen={onOpenReceipt}
          onOpenReceipts={readOnly ? undefined : onOpenReceipts}
        />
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

  // Warm the chat engine after the first paint so the first keystroke does
  // not pay the lexicon/query cold-start cost.
  useEffect(() => afterFirstPaint(() => warmChatEngine(todayISO)), [todayISO])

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
      resetConversationView()
      return true
    },
    [resumeHistory, resetConversationView],
  )

  const settlementReview = useMemo(
    () => settlement && reviewChatSettlement(settlement, state, todayISO),
    [settlement, state, todayISO],
  )
  const showIntro = !settlement && turns.length === 0 && input.trim() === ''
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
  const liveNote =
    topCandidate || interpretation?.answer || handoff
      ? null
      : liveNoteCopy(interpretation?.parsed.intent ?? 'unknown')
  const showLive =
    !settlement &&
    gateNotice?.kind !== 'overdraft' &&
    !bankActive &&
    (hasUsefulParse || handoff !== undefined || localOrigin) &&
    interpretation !== null &&
    (needsClarification ||
      topCandidate !== undefined ||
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
  const contextChips = useMemo(
    () =>
      buildContextChips({
        cycleLabel,
        paymentLabel,
        pendingReceipts: openReceipts,
        pendingInbox,
      }),
    [cycleLabel, paymentLabel, openReceipts, pendingInbox],
  )
  const questions = useMemo(
    () =>
      [
        {
          id: 'spend',
          label: '¿Cuánto puedo gastar ahora?',
          prompt: '¿Cuánto puedo gastar ahora?',
        },
        ...contextChips,
        { id: 'expenses', label: '¿Cuánto gasté este mes?', prompt: '¿Cuánto gasté este mes?' },
      ].slice(0, 4),
    [contextChips],
  )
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

  // The first welcome row paints its own tint behind the floating header.
  // For turns, native list padding keeps anchors below the controls.
  const fixedHeader = !!settlement
  const floatingInset = fixedHeader ? 0 : headerTop
  const introInset = showIntro && !historyItems.length ? floatingInset : 0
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
    if (!showIntro)
      items.push({
        key: 'conversationClear',
        type: 'conversationClear',
        data: { draft: turns.length === 0 },
      })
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

  const questionId = turns.findLast((turn) => turn.kind === 'user')?.id
  const publishedQuestion = useRef(questionId)
  useLayoutEffect(() => {
    // Android moves the viewport instead of animating cells for a new leading anchor.
    const animateScroll =
      Platform.OS === 'android' &&
      questionId !== undefined &&
      questionId !== publishedQuestion.current
    publishedQuestion.current = questionId
    dataSource.replaceData(listItems, animateScroll)
  }, [dataSource, listItems, questionId])

  const openFilter = useCallback(
    (filter: AnswerFilter) => {
      inputRef.current?.blur()
      const navigateNested = navigation.navigate as unknown as (
        name: string,
        params: unknown,
      ) => void
      markExplicitSubPageNavigation()
      navigateNested('MainTabs', {
        screen: 'PlanTab',
        params: {
          screen: 'LineaTemporalHome',
          initial: false,
          pop: true,
          params: {
            ...answerFilterToTimelineParams(filter),
            linkId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          },
        },
      })
    },
    [navigation, inputRef],
  )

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

  const openReceipt = useCallback(
    (itemId: string) => {
      navigation.navigate('ComprobanteReviewSheet', { itemId })
    },
    [navigation],
  )

  const openSavings = useCallback(
    (screen: 'MiMotoHome' | 'MetasHome') => {
      inputRef.current?.blur()
      const target = { screen: 'PlanTab' as const, params: { screen, initial: false, pop: true } }
      markExplicitSubPageNavigation()
      navigation.navigate('MainTabs', target)
    },
    [inputRef, navigation],
  )

  const openInbox = useCallback(() => {
    navigation.navigate('BandejaSheet')
  }, [navigation])

  const openTool = useCallback(
    (topic: ToolTopic, review?: ToolReview) => {
      inputRef.current?.blur()
      if (review?.kind === 'goal')
        return navigation.navigate('MetaFormSheet', {
          goalId: review.goalId,
          prefill: review.prefill,
        })
      if (review?.kind === 'allocation') return navigation.navigate('PlanPrimaSheet', review)
      switch (topic) {
        case 'net_salary':
          return navigation.navigate('SalarioNetoSheet')
        case 'overtime':
          return navigation.navigate('HorasExtraSheet')
        case 'settlement':
          return navigation.navigate('LiquidacionSheet')
        case 'vacation':
          return navigation.navigate('VacacionesSheet')
        case 'severance':
        case 'severance_interest':
          return navigation.navigate('Prestaciones')
        case 'goal_edit':
        case 'goal_create':
          return openSavings('MetasHome')
        case 'allocation':
          return navigation.navigate('PlanPrimaSheet')
      }
      const [tab, screen] = toolScreens[topic]
      const target = { screen: tab, params: { screen, initial: false, pop: true } }
      markExplicitSubPageNavigation()
      navigation.navigate('MainTabs', target)
    },
    [navigation, inputRef, openSavings],
  )

  const openTabRoute = useCallback(
    (
      tab: 'HoyTab' | 'PlanTab' | 'PlataTab',
      screen:
        | 'HoyHome'
        | 'PlanHome'
        | 'DeudasHome'
        | 'DeudaPlanSheet'
        | 'WhatIfSheet'
        | 'MovimientosHome',
    ) => {
      inputRef.current?.blur()
      const target = { screen: tab, params: { screen, initial: false, pop: true } }
      markExplicitSubPageNavigation()
      navigation.navigate('MainTabs', target)
    },
    [inputRef, navigation],
  )

  const openComprobantes = useCallback(() => {
    navigation.navigate('Comprobantes')
  }, [navigation])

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
          onSuggestion={applySuggestion}
          onOpenFilter={openFilter}
          onOpenSavings={openSavings}
          onOpenTool={openTool}
          onOpenTabRoute={openTabRoute}
          onMarkPaid={markPaid}
          onMarkReceiptPaid={markReceiptPaid}
          onCollectReceivable={collectReceivable}
          onUndoReceivable={undoReceivable}
          onPayDebt={payDebt}
          onUndoDebtPayment={undoDebtPayment}
          onEditReceipt={openMovementEdit}
          onOpenReceipt={openReceipt}
          onOpenInbox={openInbox}
          onOpenReceipts={openComprobantes}
          onRefresh={refreshAnswer}
          onReceiptEntered={clearReceiptFlight}
          onRetryNote={retryNote}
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
      handleClear,
      collectReceivable,
      undoReceivable,
      handlePick,
      openInbox,
      openComprobantes,
      applySuggestion,
      markPaid,
      markReceiptPaid,
      openFilter,
      openSavings,
      openTool,
      openTabRoute,
      clearReceiptFlight,
      openMovementEdit,
      openReceipt,
      payDebt,
      undoDebtPayment,
      refreshAnswer,
      retryNote,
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
      ),
    [historyDividerKey, historyFocus, latestTurnId, turns],
  )
  const bottomPadding = keyboardOpen
    ? insets.bottom + keyboardInset + spacing.xs
    : getFloatingBottomContentOffset(insets.bottom, layout.adaptive) -
      (layout.adaptive ? 0 : spacing.sm)
  const backdropRef = useRef<ViewRef | null>(null)
  const dockRef = useRef<ViewRef | null>(null)
  const [dockHeight, setDockHeight] = useState(CHAT_BUTTON_SIZE + 2 * spacing.xs)
  const measureDock = useCallback(() => {
    const height = dockRef.current?.getFrame().height
    if (height && height > 0) setDockHeight(Math.ceil(height))
  }, [])
  // Let messages pass behind the dock while keeping the last action reachable.
  const contentPadding = useMemo(
    () => ({
      top: introInset ? 0 : floatingInset,
      bottom: bottomPadding + dockHeight + spacing.sm,
      right: contentInsets.right,
    }),
    [introInset, floatingInset, bottomPadding, dockHeight, contentInsets.right, spacing.sm],
  )
  const suggestions = [
    ...nextStepChips,
    ...contextChips.filter((chip) => !nextStepChips.some((step) => step.prompt === chip.prompt)),
  ]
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

  const { enabled: localEnabled, status: localStatus, warmup } = useLocalModel()
  const localFallbackReady = localEnabled && localStatus.installed
  // Android can evict the prefix without updating JS. Let native check it once
  // per visit, even when the last status still says the model is loaded.
  useEffect(() => {
    if (!localFallbackReady) return
    return afterFirstPaint(() => void warmup())
  }, [localFallbackReady, warmup])
  // Foreign currency blocks registration (candidate/handoff), not queries.
  const foreignBlocksSend =
    foreignCurrency && (!!settlement || topCandidate !== undefined || handoff !== undefined)
  const sendDisabled =
    localInferring ||
    foreignBlocksSend ||
    input.trim().length === 0 ||
    bankActive ||
    (!localFallbackReady && topCandidate !== undefined && !canCommit)

  const openHistory = () =>
    navigation.navigate('HistorialAsistenteSheet', {
      entries: historyEntries,
      onResume: handleResume,
      onClearAll: clearArchivedHistory,
      onDelete: clearArchivedHistory,
    })
  const preview = (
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
            onOpen={() =>
              openHandoff(
                handoff.intent === 'transfer_pockets' && handoffTo
                  ? { ...handoff, prefill: { ...handoff.prefill, to: handoffTo } }
                  : handoff,
              )
            }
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
              onRespond={sendDisabled ? undefined : handleSend}
            />
          ) : (
            <AnswerCard
              answer={liveAnswer}
              onOpenFilter={
                liveQuery?.kind === 'goals' ||
                liveQuery?.kind === 'vehicle' ||
                liveQuery?.kind === 'tool'
                  ? undefined
                  : openFilter
              }
              onSuggestion={(patch) => (liveQuery ? respond(patch, liveQuery) : respond(patch))}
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

      {!showIntro && !settlement && input.trim() === '' && !showLive && !keyboardOpen ? (
        <ContextBar chips={suggestions} onPick={handlePick} />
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
  )
  const scrollPreview =
    !!settlement ||
    (layout.adaptive &&
      (bankActive ||
        showLive ||
        foreignBlocksSend ||
        gateNotice ||
        (pendingPrompt && input.trim())))
  return (
    <View layout={{ flex: 1, flexDirection: 'row' }} style={{ background: colors.canvas }}>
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
          paddingTop: fixedHeader ? headerTop : 0,
        }}
      >
        <View ref={backdropRef} layout={{ flex: 1 }} style={{ background: colors.canvas }}>
          <AssistantTurnList
            dataSource={dataSource}
            renderers={renderers}
            anchorItem={anchorItem}
            contentPadding={contentPadding}
            onScroll={fixedHeader ? undefined : header.onScroll}
            refreshControl={refreshControl}
          />
        </View>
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
          {scrollPreview ? (
            <ScrollView
              layout={{ flex: 0, height: previewHeight(layout.usableHeight, keyboardInset) }}
              contentInsetAdjustmentBehavior="never"
            >
              <ScrollViewContent layout={{ gap: spacing.xs }}>{preview}</ScrollViewContent>
            </ScrollView>
          ) : (
            preview
          )}
          <ChatComposer
            backdropRef={backdropRef}
            onLayoutCommit={measureDock}
            value={input}
            onChangeText={handleChangeText}
            onSend={handleSend}
            placeholder={
              settlement ? 'Corrige el monto, la fecha o el bolsillo' : composerPlaceholder
            }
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
        />
      </View>
    </View>
  )
}
