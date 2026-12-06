import { useNavigation } from 'nitro-ui-navigation'
import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  ScrollView,
  ScrollViewContent,
  Text,
  useKeyboardInset,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  EnteringView,
  getFloatingHeaderContentOffset,
  useAppKeyboardInset,
} from '../../components/ui'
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
  EXECUTION_SCORE_THRESHOLD,
} from '../../domain/chat/types'
import { hasActiveRecurringRuleMatch } from '../../domain/recurrence/suggest'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState, useStateRevision, useTodayISO } from '../../state/financialSelectors'
import { useRecurrence } from '../../state/RecurrenceStore'
import { useTheme } from '../../theme/tokens'
import { answerFilterToTimelineParams } from './assistantFilterLink'
import { AlternativeChip } from './components/AlternativeChip'
import { AssistantGlow } from './components/AssistantGlow'
import { AnswerCard } from './components/answer'
import { BankMessageCard } from './components/BankMessageCard'
import { BatchSuggestionCard } from './components/BatchSuggestionCard'
import { ChatComposer } from './components/ChatComposer'
import { ChatHeader } from './components/ChatHeader'
import { ClarifyCard } from './components/ClarifyCard'
import { type ChatCardFlight, candidateIdentity } from './components/chatLayout'
import { HandoffCard } from './components/HandoffCard'
import { IntroCard } from './components/IntroCard'
import { LiveAnswerPreview } from './components/LiveAnswerPreview'
import { NoteCard } from './components/NoteCard'
import { ReceiptCard } from './components/ReceiptCard'
import { ReceiptStackCard } from './components/ReceiptStackCard'
import { SuggestionCard } from './components/SuggestionCard'
import {
  type AssistantTurnItemData,
  appendedTurnIndexes,
  buildAssistantTurnItems,
  isTurnItemContentEqual,
} from './components/turnStaleness'
import { UserBubble } from './components/UserBubble'
import { livePreviewModel } from './livePreview'
import { type AssistantTurn, useChatSession } from './useChatSession'
import { useReceiptAttachments } from './useReceiptAttachments'

type AssistantNavigation = StackNavigationProp<RootStackParamList, 'Asistente'>
type AssistantListTypes = { turn: AssistantTurnItemData }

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
      title: 'Todavía no puedo transferir',
      body: 'Puedes mover dinero entre bolsillos desde la pestaña Movimientos.',
    }
  }
  return null
}

const TurnRow = memo(function TurnRow({
  turn,
  onUndo,
  onSuggestion,
  onOpenFilter,
  onMarkPaid,
  onMarkReceiptPaid,
  onCollectReceivable,
  onPayDebt,
  onEditReceipt,
  onOpenReceipt,
  stale,
  onRefresh,
  onReceiptEntered,
}: {
  turn: AssistantTurn
  onUndo: (turnId: string) => void
  onSuggestion: (query: QuerySpec, patch: Partial<QuerySpec>) => void
  onOpenFilter: (filter: AnswerFilter) => void
  onMarkPaid: (turnId: string, event: AnswerEvent) => void
  onMarkReceiptPaid: (turnId: string) => void
  onCollectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  onPayDebt: (turnId: string, debtId: string, dateISO: string) => void
  onEditReceipt: (ruleId: string) => void
  onOpenReceipt: (itemId: string) => void
  /** Frozen answer is older than the current store revision. */
  stale: boolean
  onRefresh: (turnId: string) => void
  onReceiptEntered: (turnId: string) => void
}) {
  const { colors, spacing, typography } = useTheme()
  const handleReceiptEntered = useCallback(() => {
    onReceiptEntered(turn.id)
  }, [onReceiptEntered, turn.id])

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
            onSuggestion={(patch) => onSuggestion(turn.query, patch)}
            onOpenFilter={onOpenFilter}
            onMarkPaid={(event) => onMarkPaid(turn.id, event)}
            onCollectReceivable={(row) => onCollectReceivable(turn.id, row)}
            onPayDebt={(debtId, dateISO) => onPayDebt(turn.id, debtId, dateISO)}
          />
          {stale ? (
            <Button
              variant="ghost"
              size="sm"
              title="Actualizar respuesta"
              accessibilityLabel="Actualizar respuesta"
              onPress={() => onRefresh(turn.id)}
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
          onUndo={() => onUndo(turn.id)}
          onMarkPaid={() => onMarkReceiptPaid(turn.id)}
          onEdit={turn.receipt.ruleId ? () => onEditReceipt(turn.receipt.ruleId!) : undefined}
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

export function AssistantScreen() {
  const navigation = useNavigation<AssistantNavigation>()
  const { colors, spacing } = useTheme()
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
    refreshAnswer,
    undo,
    clear,
    clearReceiptFlight,
    appendReceipts,
    inputRef,
    focusInput,
  } = useChatSession()
  const { matchDraft, draftFor } = useRecurrence()

  const attachments = useReceiptAttachments(appendReceipts)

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

  const showIntro = turns.length === 0 && input.trim() === ''
  // The bloom backs the empty conversation only: once a turn exists the cards
  // own the surface and the extra overdraw buys nothing.
  const glowVisible = turns.length === 0
  const bankActive =
    bankResult !== null &&
    bankResult.status !== 'rejected' &&
    (bankResult.status === 'accepted' || bankResult.observation !== undefined)
  const handoff = interpretation?.parsed.handoff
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
  const liveAnswer = interpretation?.answer
  const liveQuery = interpretation?.query
  const livePreview = liveAnswer ? livePreviewModel(liveAnswer) : null

  const [dataSource] = useState(() =>
    createListDataSource<AssistantListTypes>({
      isContentEqualByType: {
        turn: (oldItem, newItem) => isTurnItemContentEqual(oldItem.data, newItem.data),
      },
    }),
  )
  const listItems = useMemo<ListItem<AssistantListTypes>[]>(
    () => buildAssistantTurnItems(turns, stateRevision),
    [turns, stateRevision],
  )

  const previousItemsRef = useRef<readonly ListItem<AssistantListTypes>[]>([])
  useLayoutEffect(() => {
    const appended = appendedTurnIndexes(previousItemsRef.current, listItems)
    if (appended === null) {
      dataSource.replaceData(listItems, true)
    } else {
      for (const index of appended) dataSource.insertItem(index, listItems[index]!)
    }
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
        navigateNested('MainTabs', {
          screen: 'TimelineTab',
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

  const renderers = useMemo<ListRenderers<AssistantListTypes>>(
    () => ({
      turn: ({ item }) => (
        <TurnRow
          turn={item.data.turn}
          stale={item.data.stale}
          onUndo={undo}
          onSuggestion={(query, patch) => respond(patch, query)}
          onOpenFilter={openFilter}
          onMarkPaid={markPaid}
          onMarkReceiptPaid={markReceiptPaid}
          onCollectReceivable={collectReceivable}
          onPayDebt={payDebt}
          onEditReceipt={openMovementEdit}
          onOpenReceipt={openReceipt}
          onRefresh={refreshAnswer}
          onReceiptEntered={clearReceiptFlight}
        />
      ),
    }),
    [
      collectReceivable,
      markPaid,
      markReceiptPaid,
      openFilter,
      clearReceiptFlight,
      openMovementEdit,
      openReceipt,
      payDebt,
      refreshAnswer,
      respond,
      undo,
    ],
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
    navigation.navigate('MovimientoFormSheet', draft ? { draft } : {})
  }, [navigation, topCandidate])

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

  const handlePick = useCallback(
    (prompt: string) => {
      setInput(prompt)
      focusInput()
    },
    [focusInput, setInput],
  )

  const sendDisabled =
    input.trim().length === 0 || bankActive || (topCandidate !== undefined && !canCommit)
  const bottomPadding =
    keyboardInset > 0
      ? keyboardInset + Math.max(insets.bottom, spacing.lg) + spacing.sm
      : keyboardOpen
        ? Math.max(insets.bottom, spacing.lg) + spacing.md
        : Math.max(insets.bottom, spacing.md)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      {glowVisible ? <AssistantGlow /> : null}

      <View layout={{ flex: 1 }}>
        {showIntro ? (
          <ScrollView
            layout={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent
              layout={{
                paddingHorizontal: spacing.pageMargin,
                paddingTop: getFloatingHeaderContentOffset(insets.top),
                paddingBottom: spacing.lg,
              }}
            >
              <IntroCard onPick={handlePick} />
            </ScrollViewContent>
          </ScrollView>
        ) : (
          <List
            dataSource={dataSource}
            renderers={renderers}
            estimatedItemSize={96}
            anchorItem={latestTurn ? { type: 'turn', key: latestTurn.id, alignment: 1 } : undefined}
            contentPadding={{ top: getFloatingHeaderContentOffset(insets.top), bottom: spacing.sm }}
            showsVerticalScrollIndicator={false}
            layout={{ flex: 1 }}
          />
        )}
      </View>

      <View
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.sm,
          paddingBottom: bottomPadding,
          gap: spacing.sm,
        }}
        // Transparent while the bloom is up so the glow reaches the bottom
        // edge; the column layout keeps the conversation from sliding behind it.
        style={glowVisible ? undefined : { background: colors.background }}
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
                canCommit={canCommit}
                viewRef={previewRef}
                onCommit={() => commitWithFlight(topCandidate)}
                onCommitOnly={
                  topCandidate.intent === 'create_movement'
                    ? () => commitWithFlight({ ...topCandidate, registrationMode: 'register' })
                    : undefined
                }
                onIncompletePress={focusInput}
                onUseRecurrence={recurrenceMatch !== null ? openRecurrenceForm : undefined}
                onEdit={
                  topCandidate.intent === 'create_movement' && canCommit ? openForm : undefined
                }
                onOpenForm={missing.length > 0 ? openForm : undefined}
              />
            </View>
          </EnteringView>
        ) : null}

        {showLive &&
        !topCandidate &&
        interpretation?.answer === undefined &&
        interpretation?.parsed.intent === 'create_movement' ? (
          <ClarifyCard missing={[]} onOpenForm={openForm} />
        ) : null}

        {showLive && !topCandidate && handoff ? (
          <EnteringView>
            <HandoffCard
              handoff={handoff}
              onOpen={() => openHandoff(handoff)}
              onConfirm={
                handoff.intent === 'transfer_pockets'
                  ? () => transferFromHandoff(handoff.prefill)
                  : undefined
              }
              confirmLabel={handoff.intent === 'transfer_pockets' ? 'Transferir ahora' : undefined}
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

        <ChatComposer
          value={input}
          onChangeText={setInput}
          onSend={() => commitWithFlight()}
          onOpenForm={openForm}
          onClear={clear}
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
        onNew={clear}
        canReset={turns.length > 0 || input.trim() !== ''}
      />
    </View>
  )
}
