import { useNavigation } from 'nitro-ui-navigation'
import type { TextInputRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { detectForeignCurrency } from '../../domain/chat/foreignCurrency'
import { type Interpretation, interpretChatMessage } from '../../domain/chat/interpret'
import { buildBoundAnswer } from '../../domain/chat/query/engine'
import { withPayPeriods } from '../../domain/chat/query/period'
import type {
  AnswerEvent,
  AnswerReceivableRow,
  ChatAnswer,
  QueryReferenceKind,
  QuerySpec,
  TriageSnapshot,
} from '../../domain/chat/query/types'
import type { ChatReceipt, ChatUndo } from '../../domain/chat/receipt'
import { isMovementReceiptCurrent } from '../../domain/chat/receiptVersion'
import { MAX_CONVERSATION_TURNS } from '../../domain/chat/session'
import type { SettlementDraft, SettlementOrder } from '../../domain/chat/settlement'
import { reviewSettlement } from '../../domain/chat/settlementReview'
import type { ChatCandidate, ChatSlot, TransferHandoffPrefill } from '../../domain/chat/types'
import { EXECUTION_SCORE_THRESHOLD } from '../../domain/chat/types'
import {
  applyCloudChatFallback,
  CLOUD_PREFETCH_DEBOUNCE_MS,
  type CloudChatOutput,
  type CloudInferResult,
  type CloudPromptContext,
  type CloudPromptTurn,
  cleanTemplateText,
  extractPersonalCategoryAlias,
  extractPersonalEntityAlias,
  extractPersonalPocketAlias,
  isEmptyStateClarify,
  isFollowUpFragment,
  isLearnableQueryAnswer,
  matchLearnedPattern,
  shouldCloudFallback,
  shouldCloudPrefetch,
  templatizeCloudSuccess,
} from '../../domain/cloudAssistant'
import { formatCOP } from '../../domain/format'
import { looksLikeBankMessage } from '../../domain/inbox/looksLike'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import type { EngineResult } from '../../domain/inbox/types'
import { activePockets, OPERATING_POCKET_ID, pocketDisplayLabelById } from '../../domain/pockets'
import { receivableRemainingAmount } from '../../domain/receivable'
import {
  applySemanticCategoryRoute,
  applySemanticQueryRoute,
  semanticNeedFor,
} from '../../domain/semanticRouter'
import type { PocketId } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useCloudAssistant } from '../../state/CloudAssistantStore'
import { type ChatExecuteResult, useChatActions } from '../../state/chatActions'
import { useChatHistory } from '../../state/chatHistory'
import {
  useFinancialActions,
  useFinancialPreferences,
  useFinancialState,
  useProjection,
  useStateRevision,
  useTodayISO,
} from '../../state/financialSelectors'
import { useLocalModel } from '../../state/LocalModelStore'
import { useActiveProfileId } from '../../state/ProfileStore'
import { isAnswerFilter, replaceAnswer } from './answerFilters'
import { queryDependsOnTriage } from './catalog/sessionPolicy'
import {
  createTurnPrefix,
  fromStoredTurns,
  MAX_QUERY_HISTORY,
  queryHistoryKey,
  restoreQueryContext,
  toStoredTurns,
} from './chatHistoryMapping'
import {
  hasUsefulParse,
  missingSlotCopy,
  queryPatchLabel,
  unavailableIntentCopy,
} from './chatSessionCopy'
import type {
  AssistantTurn,
  ChatHistoryBlock,
  InlineCollectionEntry,
  InlineDebtPaymentEntry,
} from './chatSessionTypes'
import {
  applyInlineEventPaid,
  applyInlineReceivableCollection,
  revertInlineEventPaid,
  revertInlineReceivableCollection,
} from './components/answer/answerLabels'
import {
  amountScaleVariantAmounts,
  type ChatCardFlight,
  confirmationNeeded,
  candidateIdentity as suggestionKeyFor,
} from './components/chatLayout'
import { movementCardModel } from './components/movementCard'

export { hasUsefulParse, missingSlotCopy } from './chatSessionCopy'
export type { AssistantTurn } from './chatSessionTypes'

export interface ChatSession {
  settlement?: SettlementDraft
  changeSettlement: (patch: Partial<SettlementDraft>) => void
  cancelSettlement: () => void
  confirmSettlement: (order: SettlementOrder) => void
  turns: AssistantTurn[]
  input: string
  setInput: (text: string) => void
  interpretation: Interpretation | null
  /** Bank engine result when the pasted text looks like a bank message. */
  bankResult: EngineResult | null
  topCandidate: ChatCandidate | undefined
  batchCandidates: ChatCandidate[]
  alternatives: ChatCandidate[]
  selectAlternative: (candidate: ChatCandidate) => void
  canCommit: boolean
  missing: ChatSlot[]
  /** True while the on-device model or Gemini is inferring after send. */
  localInferring: boolean
  /** True while Gemini is prefetching a preview after the user paused typing. */
  cloudPrefetching: boolean
  /** Active inference backend while `localInferring` is true. */
  inferringSource: 'cloud' | 'local' | null
  /** Last resolution backend (used by `__DEV__` diagnostics only). */
  devResolutionSource: 'lexical' | 'learned' | 'cloud' | 'local' | null
  /** The current preview was produced by the on-device model or Gemini. */
  localOrigin: boolean
  /** Live warning after the send arrow hit a duplicate/amount gate. */
  gateNotice: GateNotice | null
  /** Input mentions a foreign currency; the chat only registers COP. */
  foreignCurrency: boolean
  /** Retries the failed registration behind an error note turn. */
  retryNote: (turnId: string) => void
  /** Records an explicit amount-scale chip pick for a candidate. */
  pickAmount: (candidate: ChatCandidate, amount: number) => void
  /** The chip amount picked for this candidate, if any. */
  amountPickFor: (candidate: ChatCandidate) => number | undefined
  hasUsefulParse: boolean
  commit: (candidate?: ChatCandidate, enterFrom?: ChatCardFlight) => void
  commitBatch: (
    candidates: readonly ChatCandidate[],
    options?: {
      registerOnly?: boolean
      userText?: string
      answer?: ChatAnswer
      query?: QuerySpec
      enterFrom?: ChatCardFlight
    },
  ) => void
  respond: (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => void
  applySuggestion: (turnId: string, patch: Partial<QuerySpec>) => void
  markPaid: (turnId: string, event: AnswerEvent) => void
  markReceiptPaid: (turnId: string) => void
  collectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  undoReceivable: (turnId: string, receivableId: string) => void
  payDebt: (turnId: string, debtId: string, dateISO: string) => void
  undoDebtPayment: (turnId: string) => void
  transferFromHandoff: (prefill: TransferHandoffPrefill) => void
  /** Clears input and preview after the movement was saved from the form. */
  dismissPreviewAfterFormSave: () => void
  refreshAnswer: (turnId: string) => void
  undo: (turnId: string) => void
  clear: () => void
  clearReceiptFlight: (turnId: string) => void
  appendReceipts: (itemIds: string[]) => void
  /** Answer turn IDs currently syncing/refreshing in-place so they never flash stale for a frame. */
  pendingFreshTurnIds?: ReadonlySet<string>
  /** Archived conversations available to resume from the history sheet. */
  historyEntries: ReturnType<typeof useChatHistory>['entries']
  /** Read-only archived messages shown above the active conversation. */
  historyBlocks: ChatHistoryBlock[]
  /** Loads the next older archived conversation; false when none remain. */
  loadPreviousHistory: () => boolean
  /** Reopens a specific archived conversation as the active one. */
  resumeHistory: (id: string) => boolean
  /** Clears all archived conversations while keeping the active one. */
  clearArchivedHistory: (id?: string) => void
  hasMoreHistory: boolean
  inputRef: RefObject<TextInputRef | null>
  focusInput: () => void
}

const PARSE_DEBOUNCE_MS = 80

/** A registered receipt becomes undoable as one atomic register-and-pay step. */
function receiptAfterPayment(
  receipt: ChatReceipt,
  ruleId: string,
  occurrenceKey: string,
): ChatReceipt {
  const next: ChatReceipt = {
    summary: receipt.summary,
    undo: { kind: 'register_and_pay', ruleId, occurrenceKey },
  }
  // Keep the rule so the receipt can still offer «Editar» after paying.
  if (receipt.ruleId !== undefined) next.ruleId = receipt.ruleId
  return next
}

/** The occurrence key an undo affects, when it touches a rule payment. */
function occurrenceKeyForUndo(undo: ChatUndo): string | undefined {
  if (undo.kind === 'unpay_occurrence' || undo.kind === 'register_and_pay')
    return undo.occurrenceKey
  return undefined
}

/** A local-model candidate only replaces the lexical turn when it can execute. */
function isExecutableChatCandidate(
  candidate: ChatCandidate | undefined,
): candidate is ChatCandidate {
  return (
    candidate !== undefined &&
    candidate.score >= EXECUTION_SCORE_THRESHOLD &&
    candidate.missing.length === 0
  )
}

/** The minimal local interpretation the chat can actually render as a turn. */
function isUsefulLocalInterpretation(interpretation: Interpretation): boolean {
  if (interpretation.settlement) return true
  if (isExecutableChatCandidate(interpretation.candidates[0])) return true
  if (interpretation.answer !== undefined && interpretation.query !== undefined) return true
  return interpretation.parsed.handoff !== undefined
}

/** Live dock warning after the send arrow hit a commit gate. */
export interface GateNotice {
  kind: 'duplicate' | 'ambiguous' | 'overdraft'
  onConfirm?: () => void
  title: string
  body: string
}

/** A candidate carrying an explicit chip pick: amount is no longer ambiguous. */
function applyAmountPick(candidate: ChatCandidate, pick: number): ChatCandidate {
  return { ...candidate, draft: { ...candidate.draft, amount: pick, ambiguousAmount: false } }
}

function gateKeyFor(text: string, candidate: ChatCandidate): string {
  return `${suggestionKeyFor(candidate)}|${text}`
}

/** Dock copy for a first bare-send tap stopped by a gate. */
function noticeForGate(kind: GateNotice['kind'], candidate: ChatCandidate): GateNotice {
  if (kind === 'duplicate') {
    return {
      kind,
      title: 'Posible duplicado',
      body: 'Si es otro movimiento, toca Enviar de nuevo.',
    }
  }
  const amounts = amountScaleVariantAmounts(candidate.draft)
  return {
    kind,
    title: 'Confirma el monto',
    body:
      amounts.length > 1
        ? `Elige ${amounts.map((amount) => formatCOP(amount)).join(' o ')}.`
        : 'Escribe el monto completo en pesos.',
  }
}

function buildRecentPromptTurns(
  turns: readonly AssistantTurn[],
  state: ReturnType<typeof useFinancialState>,
): CloudPromptTurn[] {
  const out: CloudPromptTurn[] = []
  for (let i = turns.length - 1; i >= 0 && out.length < 3; i -= 1) {
    const turn = turns[i]
    if (turn?.kind !== 'user') continue
    const next = turns[i + 1]
    let summary: string | undefined
    if (next?.kind === 'answer') {
      const q = next.query
      const parts: string[] = [`queryKind=${q.kind}`]
      if (q.movementKind) parts.push(`movementKind=${q.movementKind}`)
      if (q.category) parts.push(`category=${q.category}`)
      if (q.search) parts.push(`search=${q.search}`)
      if (q.pocketId) parts.push(`pocket=${pocketDisplayLabelById(state, q.pocketId)}`)
      if (q.period?.startISO && q.period?.endISO) {
        parts.push(`period=${q.period.startISO}..${q.period.endISO}`)
      }
      summary = parts.join(', ')
    }
    out.push({ userText: turn.text, ...(summary ? { summary } : {}) })
  }
  return out.reverse()
}

function buildCloudPromptContext(
  text: string,
  state: ReturnType<typeof useFinancialState>,
  todayISO: string,
  turns: readonly AssistantTurn[],
): CloudPromptContext {
  return {
    text,
    todayISO,
    pockets: activePockets(state).map((pocket) => ({
      name: pocket.name,
      isOperating: pocket.id === OPERATING_POCKET_ID,
    })),
    debtNames: state.debts.filter((debt) => debt.balance > 0).map((debt) => debt.name),
    goalNames: (state.goals ?? [])
      .filter((goal) => goal.status === 'active')
      .map((goal) => goal.title),
    receivableDebtors: state.receivables
      .filter((receivable) => !receivable.collected && receivableRemainingAmount(receivable) > 0)
      .map((receivable) => receivable.debtor),
    recentTurns: buildRecentPromptTurns(turns, state),
  }
}

export function useChatSession(options?: {
  triage?: TriageSnapshot
  triageRevision?: string
}): ChatSession {
  const state = useFinancialState()
  const preferences = useFinancialPreferences()
  const todayISO = useTodayISO()
  const fullYearProjection = useProjection('year')
  const stateRevision = useStateRevision()
  const { currentFinancialState, recordChatSettlement, transferBetweenPockets } =
    useFinancialActions()
  // Callbacks read the latest store values through refs so their identities stay
  // stable across commits and keystrokes; only the values they read change.
  const stateRef = useRef(state)
  stateRef.current = state
  const preferencesRef = useRef(preferences)
  preferencesRef.current = preferences
  const triageRef = useRef(options?.triage)
  triageRef.current = options?.triage
  const triageRevisionRef = useRef(options?.triageRevision)
  triageRevisionRef.current = options?.triageRevision
  const todayISORef = useRef(todayISO)
  todayISORef.current = todayISO
  const fullYearProjectionRef = useRef(fullYearProjection)
  fullYearProjectionRef.current = fullYearProjection
  /** buildAnswer against the latest store/projection and preference budgets. */
  const buildAnswerWithBudgets = useCallback(
    (query: QuerySpec) =>
      buildBoundAnswer(
        query,
        stateRef.current,
        todayISORef.current,
        fullYearProjectionRef.current,
        {
          payCycleDays: preferencesRef.current.payCycleDays,
          budgets: preferencesRef.current.budgets,
          triage: triageRef.current,
        },
      ),
    [],
  )
  const { execute, undo: undoReceipt, pay, stamp } = useChatActions()

  const cloudAssistant = useCloudAssistant()
  const cloudAssistantRef = useRef(cloudAssistant)
  cloudAssistantRef.current = cloudAssistant
  const cloudAbortRef = useRef<AbortController | null>(null)
  const cloudPrefetchRef = useRef<{
    text: string
    controller: AbortController
    promise: Promise<CloudInferResult>
    hadRecentTurns: boolean
  } | null>(null)
  const lastPrefetchedTextRef = useRef<string | null>(null)
  const lastMatchedPatternIdRef = useRef<{ text: string; patternId: string } | null>(null)
  const lastLearnedQueryTurnRef = useRef<{ patternId: string; rawText: string; at: number } | null>(
    null,
  )
  const learnedPatternByReceiptTurnRef = useRef<Map<string, string>>(new Map())
  const learnedAliasIdsByReceiptTurnRef = useRef<Map<string, string[]>>(new Map())
  const cloudConfigKey = `${cloudAssistant.enabled}:${cloudAssistant.model}:${cloudAssistant.hasApiKey}`
  const cloudConfigKeyRef = useRef(cloudConfigKey)
  if (cloudConfigKeyRef.current !== cloudConfigKey) {
    cloudConfigKeyRef.current = cloudConfigKey
    lastPrefetchedTextRef.current = null
  }
  const localModel = useLocalModel()
  // Async inference reads the latest model availability without making every
  // callback depend on download/status churn.
  const localModelRef = useRef(localModel)
  localModelRef.current = localModel
  const mountedRef = useRef(true)
  /** Invalidates an in-flight local or cloud inference after clear/unmount/new send. */
  const localRequestRef = useRef(0)
  const cancelCloudPrefetch = useCallback(() => {
    const active = cloudPrefetchRef.current
    if (active) {
      cloudPrefetchRef.current = null
      active.controller.abort()
    }
    if (mountedRef.current) setCloudPrefetching(false)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      localRequestRef.current += 1
      cloudAbortRef.current?.abort()
      cloudAbortRef.current = null
      cloudPrefetchRef.current?.controller.abort()
      cloudPrefetchRef.current = null
    }
  }, [])

  const chatHistory = useChatHistory()

  // Restore the active conversation once, rebuilding answers against the store
  // that is current today instead of replaying a stale snapshot.
  const initialTurnsRef = useRef<AssistantTurn[] | null>(null)
  if (initialTurnsRef.current === null) {
    initialTurnsRef.current = chatHistory.active
      ? fromStoredTurns(
          chatHistory.active.turns,
          (query) =>
            buildBoundAnswer(query, state, todayISO, fullYearProjection, {
              payCycleDays: preferences.payCycleDays,
              budgets: preferences.budgets,
              triage: options?.triage,
            }),
          stateRevision,
          { triageRevision: options?.triageRevision },
        )
      : []
  }
  const initialContextRef = useRef<{ lastQuery: QuerySpec | null; history: QuerySpec[] } | null>(
    null,
  )
  if (initialContextRef.current === null) {
    initialContextRef.current = restoreQueryContext(initialTurnsRef.current)
  }

  const [rawInput, setRawInput] = useState('')
  const [turns, setTurns] = useState<AssistantTurn[]>(() => initialTurnsRef.current ?? [])
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null)
  // Only sent messages and explicit card edits become context.
  const [pendingSettlement, setPendingSettlement] = useState<SettlementDraft>()
  const parsedInputRef = useRef('')
  const alternativeRef = useRef<ChatCandidate | undefined>(undefined)
  const [bankResult, setBankResult] = useState<EngineResult | null>(null)
  const [localInferring, setLocalInferring] = useState(false)
  const [cloudPrefetching, setCloudPrefetching] = useState(false)
  const [inferringSource, setInferringSource] = useState<'cloud' | 'local' | null>(null)
  const [devResolutionSource, setDevResolutionSource] = useState<
    'lexical' | 'learned' | 'cloud' | 'local' | null
  >(null)
  const [localPreview, setLocalPreview] = useState<{
    text: string
    interpretation: Interpretation
    cloudOutput?: CloudChatOutput
    hadRecentTurns?: boolean
  } | null>(null)
  const [gateNotice, setGateNotice] = useState<GateNotice | null>(null)
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const reviewPayment = useCallback(
    (result: ChatExecuteResult, confirm: (key: string) => void) => {
      if (result.manual) {
        inputRef.current?.blur()
        navigation.navigate('MarcarPagoSheet', result.manual)
        return true
      }
      const review = result.review
      if (!review) return false
      hapticNotification('warning')
      inputRef.current?.blur()
      let used = false
      setGateNotice({
        kind: 'overdraft',
        title: review.title,
        body: review.message,
        onConfirm: () => {
          if (used) return
          used = true
          setGateNotice(null)
          confirm(review.key)
        },
      })
      return true
    },
    [navigation],
  )
  const [, setAmountPicks] = useState<Record<string, number>>({})
  const [historyBlocks, setHistoryBlocks] = useState<ChatHistoryBlock[]>([])
  const [shownHistoryIds, setShownHistoryIds] = useState<string[]>([])
  const shownHistoryIdsRef = useRef<string[]>([])

  const inputRef = useRef<TextInputRef | null>(null)
  const turnPrefixRef = useRef(createTurnPrefix())
  const turnCounter = useRef(0)
  const lastQueryRef = useRef<QuerySpec | null>(initialContextRef.current.lastQuery)
  /** Recent query answers, most recent first; survives receipt-only turns. */
  const queryHistoryRef = useRef<QuerySpec[]>(initialContextRef.current.history)
  const turnsRef = useRef<AssistantTurn[]>([])
  const pendingRefreshRef = useRef<{
    turnId: string
    query: QuerySpec
    inlineDebtPayment?: InlineDebtPaymentEntry
  } | null>(null)
  const pendingSyncTurnIdsRef = useRef<Set<string>>(new Set())
  const inputValueRef = useRef('')
  const interpretationRef = useRef<Interpretation | null>(null)
  const stateRevisionRef = useRef(stateRevision)
  const transferFromHandoffRef = useRef<ChatSession['transferFromHandoff'] | null>(null)
  const committedTextRef = useRef<string | null>(null)
  /** In-flight local inference text; editing the input invalidates it. */
  const localPendingTextRef = useRef<string | null>(null)
  const localPreviewRef = useRef<{
    text: string
    interpretation: Interpretation
    cloudOutput?: CloudChatOutput
    hadRecentTurns?: boolean
  } | null>(null)
  /** Possible duplicates already shown on a first send. */
  const armedGateKeysRef = useRef<Set<string>>(new Set())
  /** Failed registrations that an error note can retry, by note turn id. */
  const retryByTurnRef = useRef<Map<string, { candidate: ChatCandidate; text: string }>>(new Map())
  /** Amount-scale picks by suggestion key, shared by cards and bare send. */
  const amountPicksRef = useRef<Record<string, number>>({})
  /** Skips the mount save and the save that follows a conversation load. */
  const skipNextSaveRef = useRef(false)
  const savedTurnsRef = useRef<AssistantTurn[] | null>(null)
  const input = rawInput
  const setInput = useCallback(
    (nextText: string) => {
      alternativeRef.current = undefined
      const trimmedNext = nextText.trim()
      if (!trimmedNext) amountPicksRef.current = {}
      if (lastPrefetchedTextRef.current !== null && lastPrefetchedTextRef.current !== trimmedNext) {
        lastPrefetchedTextRef.current = null
      }
      if (cloudPrefetchRef.current !== null && cloudPrefetchRef.current.text !== trimmedNext) {
        cancelCloudPrefetch()
      }
      committedTextRef.current = null
      armedGateKeysRef.current.clear()
      setGateNotice(null)
      if (localPreviewRef.current !== null) {
        localPreviewRef.current = null
        setLocalPreview(null)
      }
      // Editing away from the inferred text cancels the pending answer: the
      // spinner stops now instead of landing silently when it resolves.
      if (localPendingTextRef.current !== null && localPendingTextRef.current !== nextText) {
        localRequestRef.current += 1
        cloudAbortRef.current?.abort()
        cloudAbortRef.current = null
        localPendingTextRef.current = null
        setLocalInferring(false)
        setInferringSource(null)
      }
      setRawInput(nextText)
    },
    [cancelCloudPrefetch],
  )

  /** Local-model preview kept in state + ref so stable callbacks can read it. */
  const setLocalPreviewState = useCallback(
    (
      next: {
        text: string
        interpretation: Interpretation
        cloudOutput?: CloudChatOutput
        hadRecentTurns?: boolean
      } | null,
    ) => {
      localPreviewRef.current = next
      setLocalPreview(next)
    },
    [],
  )

  /**
   * Records an explicit amount-scale pick so the card, the send arrow and
   * «Registrar todos» all commit the amount the person actually chose.
   */
  const pickAmount = useCallback((candidate: ChatCandidate, amount: number) => {
    const key = suggestionKeyFor(candidate)
    amountPicksRef.current = { ...amountPicksRef.current, [key]: amount }
    setAmountPicks(amountPicksRef.current)
    setGateNotice(null)
    armedGateKeysRef.current.clear()
  }, [])

  const amountPickFor = useCallback(
    (candidate: ChatCandidate) => amountPicksRef.current[suggestionKeyFor(candidate)],
    [],
  )
  turnsRef.current = turns
  inputValueRef.current = input
  stateRevisionRef.current = stateRevision

  const nextTurnId = useCallback(() => `turn-${turnPrefixRef.current}-${++turnCounter.current}`, [])

  const hasMoreHistory = chatHistory.entries.some((entry) => !shownHistoryIds.includes(entry.id))

  useEffect(() => {
    if (savedTurnsRef.current === null) {
      savedTurnsRef.current = turns
      return
    }
    if (savedTurnsRef.current === turns) return
    savedTurnsRef.current = turns
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false
      return
    }
    chatHistory.saveActive(toStoredTurns(turns))
  }, [chatHistory.saveActive, turns])

  const activeProfile = useActiveProfileId()
  const activeProfileRef = useRef(activeProfile)
  activeProfileRef.current = activeProfile
  const interpretNow = useCallback(
    (text: string) => {
      const lexical = interpretChatMessage(text, {
        pendingSettlement,
        payCycleDays: preferencesRef.current.payCycleDays,
        state: stateRef.current,
        todayISO: todayISORef.current,
        projection: fullYearProjectionRef.current,
        budgets: preferencesRef.current.budgets,
        triage: triageRef.current,
        lastQuery: lastQueryRef.current ?? undefined,
        queryHistory: queryHistoryRef.current.length > 0 ? queryHistoryRef.current : undefined,
        personalAliases: cloudAssistantRef.current.personalAliases,
        activeProfile: activeProfileRef.current,
      })
      const patterns = cloudAssistantRef.current.learnedPatterns
      if (patterns.length > 0 && shouldCloudFallback(lexical) && !detectForeignCurrency(text)) {
        const matched = matchLearnedPattern(text, patterns, stateRef.current, todayISORef.current)
        if (matched !== null) {
          const routed = applyCloudChatFallback(matched.output, lexical, {
            rawText: text,
            state: stateRef.current,
            todayISO: todayISORef.current,
            projection: fullYearProjectionRef.current,
            payCycleDays: preferencesRef.current.payCycleDays,
            budgets: preferencesRef.current.budgets,
            triage: triageRef.current,
          })
          if (
            routed !== null &&
            isUsefulLocalInterpretation(routed) &&
            (routed.answer?.kind !== 'clarify' || isEmptyStateClarify(routed.answer))
          ) {
            lastMatchedPatternIdRef.current = { text: text.trim(), patternId: matched.pattern.id }
            return routed
          }
        }
      }
      lastMatchedPatternIdRef.current = null
      return lexical
    },
    [pendingSettlement],
  )

  const previewRevision = useRef(stateRevision)
  useEffect(() => {
    if (previewRevision.current !== stateRevision) {
      previewRevision.current = stateRevision
      armedGateKeysRef.current.clear()
      setGateNotice(null)
      setLocalPreviewState(null)
      alternativeRef.current = undefined
    }
    if (input.trim() === '') {
      parsedInputRef.current = ''
      setInterpretation(null)
      setBankResult(null)
      return
    }

    const timer = setTimeout(() => {
      const currentTodayISO = todayISORef.current
      parsedInputRef.current = input
      setInterpretation(interpretNow(input))
      setBankResult(
        looksLikeBankMessage(input)
          ? analyzeMessage(
              {
                id: 'assistant-bank',
                source: 'paste',
                body: input,
                receivedAtISO: `${currentTodayISO}T12:00:00`,
              },
              { todayISO: currentTodayISO },
            )
          : null,
      )
    }, PARSE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [input, interpretNow, stateRevision, setLocalPreviewState])

  // A local-model preview for the current text wins over the lexical
  // interpretation: the dock must confirm it like any other candidate.
  const localPreviewValid =
    localPreview !== null && localPreview.text === input.trim() ? localPreview : null
  const effectiveInterpretation =
    localPreviewValid?.interpretation ?? (input.trim() === '' ? null : interpretation)
  const settlement = input.trim() ? effectiveInterpretation?.settlement : pendingSettlement
  interpretationRef.current = effectiveInterpretation
  const isChained = (effectiveInterpretation?.steps?.length ?? 0) >= 2
  const visibleCandidates: ChatCandidate[] = effectiveInterpretation?.candidates ?? []
  const batchCandidates: ChatCandidate[] = isChained
    ? visibleCandidates.filter(
        (candidate) =>
          candidate.score >= EXECUTION_SCORE_THRESHOLD && candidate.missing.length === 0,
      )
    : []
  const hasBatch = batchCandidates.length >= 2
  const topCandidate: ChatCandidate | undefined = visibleCandidates[0]
  const alternatives = isChained ? [] : visibleCandidates.slice(1)
  const selectAlternative = useCallback(
    (candidate: ChatCandidate) => {
      if (
        !effectiveInterpretation ||
        (!localPreviewValid && parsedInputRef.current !== inputValueRef.current) ||
        isChained ||
        candidate.intent !== 'create_movement' ||
        !effectiveInterpretation.candidates.includes(candidate) ||
        topCandidate?.intent !== 'create_movement'
      )
        return
      const provenance = { ...candidate.draft.provenance }
      for (const field of ['kind', 'amount', 'frequency'] as const) {
        if (
          candidate.draft[field] !== topCandidate.draft[field] ||
          topCandidate.draft.provenance[field] === 'explicit'
        )
          provenance[field] = 'explicit'
      }
      const selected = { ...candidate, draft: { ...candidate.draft, provenance } }
      const next = {
        ...effectiveInterpretation,
        candidates: [
          selected,
          ...effectiveInterpretation.candidates.filter((item) => item !== candidate),
        ],
      }
      alternativeRef.current = selected
      armedGateKeysRef.current.clear()
      setGateNotice(null)
      if (localPreviewValid) setLocalPreviewState({ ...localPreviewValid, interpretation: next })
      else setInterpretation(next)
    },
    [effectiveInterpretation, isChained, localPreviewValid, setLocalPreviewState, topCandidate],
  )
  // Without a candidate the parsed slots are the real missing ones.
  const missing = topCandidate?.missing ?? effectiveInterpretation?.parsed.missing ?? []
  const canCommit =
    hasBatch ||
    Boolean(topCandidate && topCandidate.score >= EXECUTION_SCORE_THRESHOLD && missing.length === 0)
  const usefulParse = effectiveInterpretation
    ? hasUsefulParse(effectiveInterpretation.parsed, input)
    : false
  const foreignCurrency = detectForeignCurrency(input)

  const appendPair = useCallback(
    (
      userText: string,
      toResultTurn: (id: string) => AssistantTurn,
      retryCandidate?: ChatCandidate,
    ) => {
      const userTurn: AssistantTurn = {
        id: nextTurnId(),
        kind: 'user',
        text: userText,
      }
      let resultTurn = toResultTurn(nextTurnId())
      if (retryCandidate !== undefined && resultTurn.kind === 'note') {
        retryByTurnRef.current.set(resultTurn.id, { candidate: retryCandidate, text: userText })
        resultTurn = { ...resultTurn, retryable: true }
      }
      setTurns((prev) => [...prev, userTurn, resultTurn].slice(-MAX_CONVERSATION_TURNS))
    },
    [nextTurnId],
  )

  const rememberQuery = useCallback((query: QuerySpec) => {
    const key = queryHistoryKey(query)
    const rest = queryHistoryRef.current.filter((item) => queryHistoryKey(item) !== key)
    queryHistoryRef.current = [query, ...rest].slice(0, MAX_QUERY_HISTORY)
  }, [])

  const appendAnswerPair = useCallback(
    (text: string, answer: ChatAnswer, query: QuerySpec, reference?: QueryReferenceKind) => {
      lastQueryRef.current = query
      rememberQuery(query)
      appendPair(text, (id) => ({
        id,
        kind: 'answer',
        answer,
        query,
        queryText: text,
        stateRevision: stateRevisionRef.current,
        ...(queryDependsOnTriage(query) && triageRevisionRef.current !== undefined
          ? { triageRevision: triageRevisionRef.current }
          : {}),
        ...(reference !== undefined ? { reference } : {}),
      }))
    },
    [appendPair, rememberQuery],
  )

  const appendReceipt = useCallback(
    (receipt: ChatReceipt, label: string, refreshTurnId?: string) => {
      const turn: AssistantTurn = {
        id: nextTurnId(),
        kind: 'receipt',
        receipt,
        label,
        undone: false,
        ...(refreshTurnId !== undefined ? { refreshTurnId } : {}),
      }
      setTurns((prev) => [...prev, turn].slice(-MAX_CONVERSATION_TURNS))
    },
    [nextTurnId],
  )

  const appendNote = useCallback(
    (note: { tone?: 'neutral' | 'warning' | 'error'; title: string; body: string }) => {
      const turn: AssistantTurn = {
        id: nextTurnId(),
        kind: 'note',
        title: note.title,
        body: note.body,
        ...(note.tone !== undefined ? { tone: note.tone } : {}),
      }
      setTurns((prev) => [...prev, turn].slice(-MAX_CONVERSATION_TURNS))
    },
    [nextTurnId],
  )

  const appendReceipts = useCallback(
    (itemIds: string[]) => {
      if (itemIds.length === 0) return
      const turn: AssistantTurn = {
        id: nextTurnId(),
        kind: 'receipts',
        itemIds,
      }
      setTurns((prev) => [...prev, turn].slice(-MAX_CONVERSATION_TURNS))
    },
    [nextTurnId],
  )

  const focusInput = useCallback(() => {
    inputRef.current?.focus()
  }, [])

  /**
   * Applies a validated local-model interpretation. Money-moving results
   * (new movement, mark-paid, transfer/debt handoffs) become a dock preview
   * awaiting explicit confirmation — never an auto-registration. Queries
   * answer directly, exactly like the lexical path. Returns false when
   * there is nothing to show.
   */
  const maybeForgetRephrasedPattern = useCallback((newText: string) => {
    const last = lastLearnedQueryTurnRef.current
    if (!last) return
    if (Date.now() - last.at > 20_000) {
      lastLearnedQueryTurnRef.current = null
      return
    }
    const prevNorm = cleanTemplateText(last.rawText)
    const nextNorm = cleanTemplateText(newText)
    if (prevNorm === nextNorm || isFollowUpFragment(newText, true)) return
    const prevTokens = new Set(prevNorm.split(/\s+/).filter((token) => token.length >= 4))
    const sharesContent = nextNorm
      .split(/\s+/)
      .some((token) => token.length >= 4 && prevTokens.has(token))
    if (!sharesContent) return
    cloudAssistantRef.current.forgetLearnedPattern(last.patternId)
    lastLearnedQueryTurnRef.current = null
  }, [])

  const learnFromCloudQuery = useCallback(
    (
      text: string,
      output: CloudChatOutput | undefined,
      answer: ChatAnswer | undefined,
      hadRecentTurns: boolean,
    ) => {
      if (output?.kind !== 'query') return
      if (!isLearnableQueryAnswer(answer, output.query)) return
      if (output.query.pocket) {
        const pocketAlias = extractPersonalPocketAlias(text, output.query.pocket, stateRef.current)
        if (pocketAlias !== null) cloudAssistantRef.current.learnAlias(pocketAlias)
      }
      const entityTarget = output.query.search ?? output.query.debtName
      if (entityTarget) {
        const entityAlias = extractPersonalEntityAlias(text, entityTarget)
        if (entityAlias !== null) cloudAssistantRef.current.learnAlias(entityAlias)
      }
      const learned = templatizeCloudSuccess({
        rawText: text,
        output,
        state: stateRef.current,
        todayISO: todayISORef.current,
        hadRecentTurns,
      })
      if (learned !== null) cloudAssistantRef.current.learnPattern(learned)
    },
    [],
  )

  const applyLocalInterpretation = useCallback(
    (
      text: string,
      fallback: Interpretation,
      cloudOutput?: CloudChatOutput,
      hadRecentTurns = false,
    ): boolean => {
      const top = fallback.candidates[0]
      if (isExecutableChatCandidate(top)) {
        setLocalPreviewState({
          text,
          interpretation: fallback,
          ...(cloudOutput !== undefined ? { cloudOutput, hadRecentTurns } : {}),
        })
        inputRef.current?.blur()
        return true
      }

      if (fallback.answer !== undefined && fallback.query !== undefined) {
        if (cloudOutput !== undefined) {
          learnFromCloudQuery(text, cloudOutput, fallback.answer, hadRecentTurns)
          setDevResolutionSource('cloud')
        } else {
          setDevResolutionSource('local')
        }
        appendAnswerPair(text, fallback.answer, fallback.query, fallback.reference)
        setInput('')
        setInterpretation(null)
        inputRef.current?.blur()
        return true
      }

      if (!fallback.settlement && fallback.parsed.handoff === undefined) return false
      // Debt, receivable and transfer handoffs render the same HandoffCard
      // as lexical ones, so the form prefill and destination pickers apply.
      setLocalPreviewState({
        text,
        interpretation: fallback,
        ...(cloudOutput !== undefined ? { cloudOutput, hadRecentTurns } : {}),
      })
      inputRef.current?.blur()
      return true
    },
    [appendAnswerPair, learnFromCloudQuery, setInput, setLocalPreviewState],
  )
  /**
   * Opt-in offline semantic router: uses on-device embeddings only when the
   * lexical engine could not classify a query paraphrase or infer a category
   * on an amount-backed draft. Never generates text, amounts, or dates.
   */
  const startLocalFallback = useCallback(
    (text: string, current: Interpretation, onLexicalFallback: () => void): boolean => {
      const model = localModelRef.current
      if (text === '' || !model.enabled || !model.status.installed) return false
      if (detectForeignCurrency(text)) return false
      const need = semanticNeedFor(current)
      if (need === null) return false
      if (localPendingTextRef.current === text) return true

      const requestId = localRequestRef.current + 1
      localRequestRef.current = requestId
      localPendingTextRef.current = text
      setLocalPreviewState(null)
      setInferringSource('local')
      setLocalInferring(true)

      let request: ReturnType<typeof model.routeText>
      try {
        request = model.routeText(text, need)
      } catch {
        localPendingTextRef.current = null
        setLocalInferring(false)
        setInferringSource(null)
        return false
      }

      void request
        .then((route) => {
          if (requestId === localRequestRef.current) {
            localPendingTextRef.current = null
            if (mountedRef.current) {
              setLocalInferring(false)
              setInferringSource(null)
            }
          }
          if (!mountedRef.current || requestId !== localRequestRef.current) return
          if (inputValueRef.current.trim() !== text) return

          const routed =
            need === 'query' && route?.query
              ? applySemanticQueryRoute(current, route.query, {
                  rawText: text,
                  state: stateRef.current,
                  todayISO: todayISORef.current,
                  projection: fullYearProjectionRef.current,
                  budgets: preferencesRef.current.budgets,
                  triage: triageRef.current,
                  payCycleDays: preferencesRef.current.payCycleDays,
                })
              : need === 'category' && route?.category
                ? applySemanticCategoryRoute(current, route.category, {
                    state: stateRef.current,
                    todayISO: todayISORef.current,
                  })
                : null

          if (routed === null || !isUsefulLocalInterpretation(routed)) {
            model.recordMiss({
              task: 'CHAT',
              text,
              lexicalIntent: current.parsed.intent,
              modelOutput: JSON.stringify(route ?? null),
              todayISO: todayISORef.current,
            })
            onLexicalFallback()
            return
          }
          if (!applyLocalInterpretation(text, routed)) onLexicalFallback()
        })
        .catch(() => {
          if (requestId === localRequestRef.current) {
            localPendingTextRef.current = null
            if (mountedRef.current) {
              setLocalInferring(false)
              setInferringSource(null)
            }
          }
          if (!mountedRef.current || requestId !== localRequestRef.current) return
          if (inputValueRef.current.trim() !== text) return
          model.recordMiss({
            task: 'CHAT',
            text,
            lexicalIntent: current.parsed.intent,
            modelOutput: 'error',
            todayISO: todayISORef.current,
          })
          onLexicalFallback()
        })
      return true
    },
    [applyLocalInterpretation, setLocalPreviewState],
  )

  useEffect(() => {
    const trimmed = input.trim()
    if (
      !cloudAssistant.enabled ||
      !cloudAssistant.hasApiKey ||
      trimmed === '' ||
      interpretation === null ||
      parsedInputRef.current !== input ||
      localPendingTextRef.current !== null ||
      bankResult !== null
    ) {
      if (cloudPrefetchRef.current !== null && cloudPrefetchRef.current.text !== trimmed) {
        cancelCloudPrefetch()
      }
      return
    }
    if (localPreviewRef.current?.text === trimmed) return
    if (lastPrefetchedTextRef.current === trimmed) return
    if (!shouldCloudPrefetch(trimmed, interpretation)) {
      cancelCloudPrefetch()
      return
    }
    if (cloudPrefetchRef.current?.text === trimmed) return

    const timer = setTimeout(() => {
      if (!mountedRef.current) return
      if (inputValueRef.current.trim() !== trimmed) return
      if (localPendingTextRef.current !== null) return
      if (localPreviewRef.current?.text === trimmed) return
      if (lastPrefetchedTextRef.current === trimmed) return

      const cloud = cloudAssistantRef.current
      if (!cloud.enabled || !cloud.hasApiKey) return

      cancelCloudPrefetch()
      lastPrefetchedTextRef.current = trimmed
      const controller = new AbortController()
      const context = buildCloudPromptContext(
        trimmed,
        stateRef.current,
        todayISORef.current,
        turnsRef.current,
      )
      const hadRecentTurns = turnsRef.current.length > 0
      const promise = cloud.inferChat(context, controller.signal)
      cloudPrefetchRef.current = { text: trimmed, controller, promise, hadRecentTurns }
      setCloudPrefetching(true)

      void promise
        .then((result) => {
          if (cloudPrefetchRef.current?.controller === controller) {
            cloudPrefetchRef.current = null
            if (mountedRef.current) setCloudPrefetching(false)
          }
          if (!mountedRef.current) return
          if (inputValueRef.current.trim() !== trimmed) return
          if (localPendingTextRef.current !== null) return
          if (!result.ok) return

          const routed = applyCloudChatFallback(result.data, interpretation, {
            rawText: trimmed,
            state: stateRef.current,
            todayISO: todayISORef.current,
            projection: fullYearProjectionRef.current,
            payCycleDays: preferencesRef.current.payCycleDays,
            budgets: preferencesRef.current.budgets,
            triage: triageRef.current,
          })
          if (routed !== null && isUsefulLocalInterpretation(routed)) {
            setLocalPreviewState({
              text: trimmed,
              interpretation: routed,
              cloudOutput: result.data,
              hadRecentTurns,
            })
          }
        })
        .catch(() => {
          if (cloudPrefetchRef.current?.controller === controller) {
            cloudPrefetchRef.current = null
            if (mountedRef.current) setCloudPrefetching(false)
          }
        })
    }, CLOUD_PREFETCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [
    bankResult,
    cancelCloudPrefetch,
    cloudAssistant.enabled,
    cloudAssistant.hasApiKey,
    input,
    interpretation,
    setLocalPreviewState,
  ])

  const startAsyncFallback = useCallback(
    (text: string, current: Interpretation, onLexicalFallback: () => void): boolean => {
      if (text === '' || detectForeignCurrency(text)) return false
      const cloud = cloudAssistantRef.current
      if (cloud.enabled && cloud.hasApiKey && shouldCloudFallback(current)) {
        if (localPendingTextRef.current === text) return true

        cloudAbortRef.current?.abort()
        maybeForgetRephrasedPattern(text)
        let controller: AbortController
        let requestPromise: Promise<CloudInferResult>
        let hadRecentTurns = turnsRef.current.length > 0
        if (cloudPrefetchRef.current?.text === text) {
          controller = cloudPrefetchRef.current.controller
          requestPromise = cloudPrefetchRef.current.promise
          hadRecentTurns = cloudPrefetchRef.current.hadRecentTurns
          cloudPrefetchRef.current = null
          setCloudPrefetching(false)
        } else {
          cancelCloudPrefetch()
          controller = new AbortController()
          const context = buildCloudPromptContext(
            text,
            stateRef.current,
            todayISORef.current,
            turnsRef.current,
          )
          requestPromise = cloud.inferChat(context, controller.signal)
        }
        cloudAbortRef.current = controller
        const requestId = localRequestRef.current + 1
        localRequestRef.current = requestId
        localPendingTextRef.current = text
        setLocalPreviewState(null)
        setInferringSource('cloud')
        setLocalInferring(true)

        void requestPromise
          .then((result) => {
            if (requestId === localRequestRef.current) {
              cloudAbortRef.current = null
              localPendingTextRef.current = null
              if (mountedRef.current) {
                setLocalInferring(false)
                setInferringSource(null)
              }
            }
            if (!mountedRef.current || requestId !== localRequestRef.current) return
            if (inputValueRef.current.trim() !== text) return

            if (!result.ok) {
              if (result.code === 'aborted') return
              if (result.code === 'invalid_key' || result.code === 'rate_limited') {
                appendPair(text, (id) => ({
                  id,
                  kind: 'note',
                  tone: 'warning',
                  title:
                    result.code === 'invalid_key'
                      ? 'Revisa tu clave de Gemini'
                      : 'Límite de Gemini alcanzado',
                  body: result.message,
                }))
                setInput('')
                setInterpretation(null)
                inputRef.current?.blur()
                return
              }
              if (startLocalFallback(text, current, onLexicalFallback)) return
              if (result.code === 'network' || result.code === 'timeout') {
                appendPair(text, (id) => ({
                  id,
                  kind: 'note',
                  tone: 'warning',
                  title: result.code === 'timeout' ? 'Gemini tardó demasiado' : 'Sin conexión',
                  body: result.message,
                }))
                setInput('')
                setInterpretation(null)
                inputRef.current?.blur()
                return
              }
              onLexicalFallback()
              return
            }

            const routed = applyCloudChatFallback(result.data, current, {
              rawText: text,
              state: stateRef.current,
              todayISO: todayISORef.current,
              projection: fullYearProjectionRef.current,
              payCycleDays: preferencesRef.current.payCycleDays,
              budgets: preferencesRef.current.budgets,
              triage: triageRef.current,
            })

            if (routed === null || !isUsefulLocalInterpretation(routed)) {
              if (startLocalFallback(text, current, onLexicalFallback)) return
              onLexicalFallback()
              return
            }
            if (!applyLocalInterpretation(text, routed, result.data, hadRecentTurns)) {
              onLexicalFallback()
            }
          })
          .catch(() => {
            if (requestId === localRequestRef.current) {
              cloudAbortRef.current = null
              localPendingTextRef.current = null
              if (mountedRef.current) {
                setLocalInferring(false)
                setInferringSource(null)
              }
            }
            if (!mountedRef.current || requestId !== localRequestRef.current) return
            if (inputValueRef.current.trim() !== text) return
            if (!startLocalFallback(text, current, onLexicalFallback)) onLexicalFallback()
          })
        return true
      }

      return startLocalFallback(text, current, onLexicalFallback)
    },
    [
      appendPair,
      applyLocalInterpretation,
      cancelCloudPrefetch,
      maybeForgetRephrasedPattern,
      setInput,
      setLocalPreviewState,
      startLocalFallback,
    ],
  )

  // A payment updates the store asynchronously. Recompute the frozen answer on
  // the next state pass (or sync revision for inline-toggled answers) so the
  // card reflects the new paid/registered reality without turning stale.
  useEffect(() => {
    const pending = pendingRefreshRef.current
    const syncIds = pendingSyncTurnIdsRef.current
    if (!pending && syncIds.size === 0) return
    pendingRefreshRef.current = null
    const synced = syncIds.size > 0 ? new Set(syncIds) : undefined
    syncIds.clear()
    const refreshedAnswer = pending ? buildAnswerWithBudgets(pending.query) : undefined
    setTurns((prev) =>
      prev.map((turn) => {
        if (turn.kind !== 'answer') return turn
        if (pending && turn.id === pending.turnId && refreshedAnswer !== undefined) {
          return {
            ...turn,
            answer: refreshedAnswer,
            inlinePaid: undefined,
            inlineCollections: undefined,
            inlineDebtPayment: pending.inlineDebtPayment,
            stateRevision,
            ...(queryDependsOnTriage(pending.query) && triageRevisionRef.current !== undefined
              ? { triageRevision: triageRevisionRef.current }
              : {}),
          }
        }
        if (synced?.has(turn.id)) {
          return { ...turn, stateRevision }
        }
        return turn
      }),
    )
  }, [buildAnswerWithBudgets, stateRevision])

  const refreshAnswer = useCallback(
    (turnId: string, filteredQuery?: QuerySpec) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return
      const query = filteredQuery ?? turn.query
      const answer = buildAnswerWithBudgets(query)
      const revision = stateRevisionRef.current
      const triageRevision = triageRevisionRef.current
      const update = (prev: AssistantTurn[]) =>
        replaceAnswer(prev, turnId, query, answer, revision, triageRevision)
      if (filteredQuery) {
        // Editing an older card must not promote it over a more recent question.
        const context = restoreQueryContext(update(turnsRef.current))
        queryHistoryRef.current = context.history
        if (lastQueryRef.current === turn.query) lastQueryRef.current = query
      }
      setTurns(update)
    },
    [buildAnswerWithBudgets],
  )

  const dismissPreviewAfterFormSave = useCallback(() => {
    cancelCloudPrefetch()
    lastPrefetchedTextRef.current = null
    setPendingSettlement(undefined)
    committedTextRef.current = null
    setRawInput('')
    setInterpretation(null)
    setBankResult(null)
    setLocalPreviewState(null)
    armedGateKeysRef.current.clear()
    setGateNotice(null)
  }, [cancelCloudPrefetch, setLocalPreviewState])

  const cancelSettlement = useCallback(() => {
    setPendingSettlement(undefined)
    setInput('')
    setInterpretation(null)
    setBankResult(null)
  }, [setInput])

  const stageSettlement = useCallback(
    (draft: SettlementDraft) => {
      const text = inputValueRef.current.trim()
      if (text) {
        const review = reviewSettlement(draft, stateRef.current, todayISORef.current)
        appendPair(text, (id) => ({
          id,
          kind: 'note',
          title: review.title,
          body: review.prompt ?? 'Revisa los datos antes de confirmar.',
        }))
      }
      setPendingSettlement(draft)
      setInput('')
      setInterpretation(null)
      setBankResult(null)
    },
    [appendPair, setInput],
  )

  const changeSettlement = (patch: Partial<SettlementDraft>) => {
    if (!settlement || inputValueRef.current !== input || foreignCurrency) return
    stageSettlement({ ...settlement, ...patch })
  }

  const confirmSettlement = (order: SettlementOrder) => {
    if (!settlement || foreignCurrency || inputValueRef.current !== input) return
    const result = recordChatSettlement(order, state)
    if (!result.ok) {
      appendNote({ tone: 'error', title: 'Revisa la operación', body: result.error })
      return
    }
    const { receipt } = result
    const refreshTurnId = settlement.refreshTurnId
    const turn = turnsRef.current.find((item) => item.id === refreshTurnId)
    if (turn?.kind === 'answer' && !input.trim()) {
      if (turn.answer.kind === 'receivables') {
        const { answer: updatedAnswer, applied } = applyInlineReceivableCollection(
          turn.answer,
          order.parts,
        )
        if (applied.length > 0) {
          const added: Record<string, InlineCollectionEntry> = {}
          for (const entry of applied) {
            added[entry.id] = {
              receipt,
              collectedAmount: entry.collectedAmount,
              partial: entry.partial,
            }
          }
          pendingSyncTurnIdsRef.current.add(turn.id)
          setTurns((prev) =>
            prev.map((item) =>
              item.id === turn.id && item.kind === 'answer'
                ? {
                    ...item,
                    answer: updatedAnswer,
                    inlineCollections: { ...item.inlineCollections, ...added },
                  }
                : item,
            ),
          )
          cancelSettlement()
          hapticNotification('success')
          return
        }
      }
      if (turn.answer.kind === 'debts') {
        pendingRefreshRef.current = {
          turnId: turn.id,
          query: turn.query,
          inlineDebtPayment: { receipt, summary: receipt.summary },
        }
        cancelSettlement()
        hapticNotification('success')
        return
      }
    }
    if (turn?.kind === 'answer') pendingRefreshRef.current = { turnId: turn.id, query: turn.query }
    if (input.trim()) {
      appendPair(input.trim(), (id) => ({
        id,
        kind: 'receipt',
        receipt,
        label: receipt.summary,
        refreshTurnId,
        undone: false,
      }))
    } else appendReceipt(receipt, receipt.summary, refreshTurnId)
    cancelSettlement()
    hapticNotification('success')
  }

  const commitBatch = useCallback(
    (
      candidates: readonly ChatCandidate[],
      options?: {
        registerOnly?: boolean
        userText?: string
        answer?: ChatAnswer
        query?: QuerySpec
        enterFrom?: ChatCardFlight
      },
    ) => {
      if (candidates.length === 0) return
      const text = (options?.userText ?? inputValueRef.current).trim()
      if (detectForeignCurrency(inputValueRef.current)) {
        appendNote({
          tone: 'warning',
          title: 'Otra moneda',
          body: 'Escribe el monto en pesos colombianos.',
        })
        return
      }
      if (text !== '' && committedTextRef.current === text) return
      const pickedItems = candidates.map((item) => {
        const pick = amountPicksRef.current[suggestionKeyFor(item)]
        return pick !== undefined && item.intent === 'create_movement'
          ? applyAmountPick(item, pick)
          : item
      })
      for (const item of pickedItems) {
        const key = gateKeyFor(text, item)
        const kind = confirmationNeeded(item, armedGateKeysRef.current.has(key))
        if (!kind) continue
        if (kind === 'duplicate') armedGateKeysRef.current.add(key)
        hapticNotification('warning')
        setGateNotice(noticeForGate(kind, item))
        inputRef.current?.blur()
        return
      }
      armedGateKeysRef.current.clear()
      setGateNotice(null)
      if (text !== '') committedTextRef.current = text

      const nextTurns: AssistantTurn[] = []
      if (text !== '') {
        nextTurns.push({
          id: nextTurnId(),
          kind: 'user',
          text,
        })
      }

      let anySucceeded = false
      let anyError = false
      let flightAssigned = false
      for (const picked of pickedItems) {
        const effective: ChatCandidate =
          options?.registerOnly && picked.intent === 'create_movement'
            ? { ...picked, registrationMode: 'register' }
            : picked
        const result = execute(effective)
        if (result.ok && result.receipt) {
          anySucceeded = true
          const enterFrom =
            !flightAssigned && options?.enterFrom !== undefined ? options.enterFrom : undefined
          if (enterFrom !== undefined) flightAssigned = true
          nextTurns.push({
            id: nextTurnId(),
            kind: 'receipt',
            receipt: result.receipt,
            label: effective.label,
            undone: false,
            movement: movementCardModel(
              effective,
              todayISORef.current,
              activePockets(stateRef.current),
            ),
            ...(enterFrom !== undefined ? { enterFrom } : {}),
          })
        } else {
          if (!result.review) anyError = true
          const noteId = nextTurnId()
          retryByTurnRef.current.set(noteId, { candidate: effective, text })
          nextTurns.push({
            id: noteId,
            kind: 'note',
            tone: result.review ? 'warning' : 'error',
            title: result.review ? 'Saldo insuficiente' : 'No se pudo registrar',
            body:
              result.review?.message ?? result.error ?? 'Revisa los datos e inténtalo de nuevo.',
            retryable: true,
          })
        }
      }

      if (options?.answer && options.query) {
        lastQueryRef.current = options.query
        rememberQuery(options.query)
        nextTurns.push({
          id: nextTurnId(),
          kind: 'answer',
          answer: options.answer,
          query: options.query,
          queryText: text,
          stateRevision: stateRevisionRef.current,
          ...(queryDependsOnTriage(options.query) && triageRevisionRef.current !== undefined
            ? { triageRevision: triageRevisionRef.current }
            : {}),
        })
      } else if (anySucceeded) {
        lastQueryRef.current = null
      }
      if (!anySucceeded) {
        // Nothing registered: the preserved text must stay retryable.
        committedTextRef.current = null
        armedGateKeysRef.current.clear()
        setGateNotice(null)
      }

      setTurns((prev) => [...prev, ...nextTurns].slice(-MAX_CONVERSATION_TURNS))
      if (anySucceeded) {
        hapticNotification('success')
        amountPicksRef.current = {}
        setRawInput('')
        setInterpretation(null)
        setLocalPreviewState(null)
        armedGateKeysRef.current.clear()
      } else if (anyError) {
        hapticNotification('error')
      }
      inputRef.current?.blur()
    },
    [appendNote, execute, nextTurnId, rememberQuery, setLocalPreviewState],
  )

  const commit = useCallback(
    function submit(
      candidate?: ChatCandidate,
      enterFrom?: ChatCardFlight,
      confirmed?: string,
    ): void {
      const text = inputValueRef.current.trim()
      if (text === '' && !candidate) return
      if (localPendingTextRef.current !== null) return

      const preview =
        localPreviewRef.current !== null && localPreviewRef.current.text === text
          ? localPreviewRef.current
          : null
      const current = candidate ? null : (preview?.interpretation ?? interpretNow(text))
      if (current?.settlement) {
        if (!detectForeignCurrency(text)) stageSettlement(current.settlement)
        return
      }
      if (pendingSettlement) setPendingSettlement(undefined)
      if (!candidate && (current?.steps?.length ?? 0) >= 2) {
        const executable = (current?.candidates ?? []).filter(
          (item) => item.score >= EXECUTION_SCORE_THRESHOLD && item.missing.length === 0,
        )
        if (executable.length >= 2) {
          commitBatch(executable, {
            userText: text,
            answer: current?.answer,
            query: current?.query,
            ...(enterFrom !== undefined ? { enterFrom } : {}),
          })
          return
        }
      }

      const parsed = current?.parsed ?? interpretationRef.current?.parsed
      const selected = alternativeRef.current
      const chosen =
        candidate ??
        (selected
          ? current?.candidates.find(
              (item) => suggestionKeyFor(item) === suggestionKeyFor(selected),
            )
          : current?.candidates[0])
      if (!candidate && selected && !chosen) {
        alternativeRef.current = undefined
        setInterpretation(current)
        return
      }
      // Foreign amounts may be queried, but never registered as COP.
      const finishForeign = () => {
        appendPair(text, (id) => ({
          id,
          kind: 'note',
          tone: 'warning',
          title: 'Otra moneda',
          body: 'Escribe el monto en pesos colombianos.',
        }))
        focusInput()
      }
      const foreign = detectForeignCurrency(inputValueRef.current)

      if (!chosen) {
        if (current?.answer && current.query) {
          const answer = current.answer
          const query = current.query
          const reference = current.reference
          const finishAnswer = () => {
            if (preview?.cloudOutput?.kind === 'query') {
              maybeForgetRephrasedPattern(text)
              learnFromCloudQuery(
                text,
                preview.cloudOutput,
                answer,
                preview.hadRecentTurns ?? false,
              )
              setDevResolutionSource('cloud')
            } else if (lastMatchedPatternIdRef.current?.text === text) {
              const patternId = lastMatchedPatternIdRef.current.patternId
              cloudAssistantRef.current.touchLearnedPattern(patternId)
              lastLearnedQueryTurnRef.current = { patternId, rawText: text, at: Date.now() }
              setDevResolutionSource('learned')
            } else {
              maybeForgetRephrasedPattern(text)
              setDevResolutionSource('lexical')
            }
            appendAnswerPair(text, answer, query, reference)
            setInput('')
            setInterpretation(null)
            inputRef.current?.blur()
          }
          if (preview === null && startAsyncFallback(text, current, finishAnswer)) return
          finishAnswer()
          return
        }

        if (foreign) {
          finishForeign()
          return
        }

        // The send arrow executes a transfer handoff like its card does,
        // instead of answering that transfers are unavailable.
        if (parsed?.handoff?.intent === 'transfer_pockets') {
          transferFromHandoffRef.current?.(parsed.handoff.prefill)
          return
        }

        const finishUnavailable = () => {
          const copy = unavailableIntentCopy(parsed?.intent)
          lastQueryRef.current = null
          appendPair(text, (id) => ({
            id,
            kind: 'note',
            title: copy.title,
            body: copy.body,
          }))
          setInput('')
          setInterpretation(null)
          inputRef.current?.blur()
        }
        // Sending is the only inference point: Gemini (if configured) or the
        // opt-in local model gets a chance when the lexical engine failed.
        if (
          preview === null &&
          current !== null &&
          startAsyncFallback(text, current, finishUnavailable)
        )
          return
        finishUnavailable()
        return
      }

      let chosenReady =
        !candidate && selected
          ? { ...chosen, draft: { ...chosen.draft, provenance: selected.draft.provenance } }
          : chosen
      if (chosenReady.score < EXECUTION_SCORE_THRESHOLD || chosenReady.missing.length > 0) {
        const finishMissing = () => {
          const slot = chosenReady.missing[0]
          const copy = slot
            ? missingSlotCopy(slot)
            : {
                title: 'Falta un dato',
                body: 'Ajusta el texto e inténtalo de nuevo.',
              }
          appendPair(text, (id) => ({
            id,
            kind: 'note',
            tone: 'warning',
            title: copy.title,
            body: copy.body,
          }))
          focusInput()
        }
        if (foreign) {
          finishForeign()
          return
        }
        if (
          preview === null &&
          current !== null &&
          startAsyncFallback(text, current, finishMissing)
        )
          return
        finishMissing()
        return
      }

      if (text !== '' && committedTextRef.current === text) return
      if (foreign) {
        finishForeign()
        return
      }

      if (candidate === undefined && chosenReady.intent === 'create_movement') {
        const pick = amountPicksRef.current[suggestionKeyFor(chosenReady)]
        if (pick !== undefined) {
          const variant = (interpretationRef.current?.candidates ?? []).find(
            (item) =>
              item.intent === 'create_movement' &&
              item.draft.amount === pick &&
              item.draft.kind === chosenReady.draft.kind &&
              item.draft.frequency === chosenReady.draft.frequency &&
              item.draft.title === chosenReady.draft.title &&
              item.draft.category === chosenReady.draft.category &&
              item.draft.startDateISO === chosenReady.draft.startDateISO &&
              item.draft.pocketId === chosenReady.draft.pocketId,
          )
          chosenReady =
            variant !== undefined
              ? { ...variant, draft: { ...variant.draft, ambiguousAmount: false } }
              : applyAmountPick(chosenReady, pick)
        }
      }

      const executableChosen: ChatCandidate = chosenReady

      // The card confirms duplicate actions itself. Sending never chooses a scale.
      if (candidate === undefined) {
        const key = gateKeyFor(text, executableChosen)
        const kind = confirmationNeeded(executableChosen, armedGateKeysRef.current.has(key))
        if (kind) {
          if (kind === 'duplicate') armedGateKeysRef.current.add(key)
          hapticNotification('warning')
          setGateNotice(noticeForGate(kind, executableChosen))
          inputRef.current?.blur()
          return
        }
        armedGateKeysRef.current.delete(key)
      }
      setGateNotice(null)
      committedTextRef.current = text

      const result = execute(executableChosen, confirmed)
      if (reviewPayment(result, (key) => submit(executableChosen, undefined, key))) {
        committedTextRef.current = null
        return
      }
      const receipt = result.receipt

      if (result.ok && receipt) {
        let learnedIdForReceipt: string | null = null
        const learnedAliasIds: string[] = []
        if (preview?.cloudOutput?.kind === 'action' && !selected) {
          const action = preview.cloudOutput.action
          const categoryAlias = extractPersonalCategoryAlias(action)
          if (categoryAlias !== null) {
            cloudAssistantRef.current.learnAlias(categoryAlias)
            learnedAliasIds.push(categoryAlias.id)
          }
          const pocketAlias = extractPersonalPocketAlias(text, action.pocket, stateRef.current)
          if (pocketAlias !== null) {
            cloudAssistantRef.current.learnAlias(pocketAlias)
            learnedAliasIds.push(pocketAlias.id)
          }
          const learned = templatizeCloudSuccess({
            rawText: text,
            output: preview.cloudOutput,
            state: stateRef.current,
            todayISO: todayISORef.current,
            hadRecentTurns: preview.hadRecentTurns ?? false,
          })
          if (learned !== null) {
            cloudAssistantRef.current.learnPattern(learned)
            learnedIdForReceipt = learned.id
          }
          setDevResolutionSource('cloud')
        } else if (lastMatchedPatternIdRef.current?.text === text) {
          learnedIdForReceipt = lastMatchedPatternIdRef.current.patternId
          cloudAssistantRef.current.touchLearnedPattern(learnedIdForReceipt)
          setDevResolutionSource('learned')
        } else if (preview !== null) {
          setDevResolutionSource('local')
        } else {
          setDevResolutionSource('lexical')
        }
        let createdReceiptTurnId: string | null = null
        lastQueryRef.current = null
        appendPair(text, (id) => {
          createdReceiptTurnId = id
          return {
            id,
            kind: 'receipt',
            receipt,
            label: executableChosen.label,
            undone: false,
            movement: movementCardModel(
              executableChosen,
              todayISORef.current,
              activePockets(stateRef.current),
            ),
            ...(enterFrom !== undefined ? { enterFrom } : {}),
          }
        })
        if (createdReceiptTurnId !== null && learnedIdForReceipt !== null) {
          learnedPatternByReceiptTurnRef.current.set(createdReceiptTurnId, learnedIdForReceipt)
        }
        if (createdReceiptTurnId !== null && learnedAliasIds.length > 0) {
          learnedAliasIdsByReceiptTurnRef.current.set(createdReceiptTurnId, learnedAliasIds)
        }
        hapticNotification('success')
        setRawInput('')
        setInterpretation(null)
        setLocalPreviewState(null)
        alternativeRef.current = undefined
        amountPicksRef.current = {}
        armedGateKeysRef.current.clear()
        inputRef.current?.blur()
        return
      }

      lastQueryRef.current = null
      // Keep the typed text (and any local preview) so it can be fixed and
      // retried from the card or the error note's Reintentar action.
      committedTextRef.current = null
      appendPair(
        text,
        (id) => ({
          id,
          kind: 'note',
          tone: 'error',
          title: 'No se pudo registrar',
          body: result.error ?? 'Inténtalo de nuevo.',
        }),
        executableChosen,
      )
      hapticNotification('error')
      inputRef.current?.blur()
    },
    [
      appendAnswerPair,
      appendPair,
      commitBatch,
      pendingSettlement,
      stageSettlement,
      execute,
      reviewPayment,
      focusInput,
      interpretNow,
      learnFromCloudQuery,
      maybeForgetRephrasedPattern,
      setInput,
      setLocalPreviewState,
      startAsyncFallback,
    ],
  )

  /**
   * Re-executes the candidate behind a failed-registration note without
   * touching the current draft: the new attempt appends its own turn pair.
   */
  const retryNote = useCallback(
    function retry(turnId: string, confirmed?: string): void {
      const failed = retryByTurnRef.current.get(turnId)
      if (failed === undefined) return
      // Never clobber an in-flight inference or the draft behind it; the
      // retry stays available once the pending answer lands.
      if (localPendingTextRef.current !== null) return
      const result = execute(failed.candidate, confirmed)
      if (reviewPayment(result, (key) => retry(turnId, key))) return
      retryByTurnRef.current.delete(turnId)
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === turnId && turn.kind === 'note' ? { ...turn, retryable: false } : turn,
        ),
      )
      committedTextRef.current = null
      const receipt = result.receipt
      lastQueryRef.current = null
      if (result.ok && receipt) {
        appendPair(failed.text, (id) => ({
          id,
          kind: 'receipt',
          receipt,
          label: failed.candidate.label,
          undone: false,
          movement: movementCardModel(
            failed.candidate,
            todayISORef.current,
            activePockets(stateRef.current),
          ),
        }))
        hapticNotification('success')
      } else {
        appendPair(
          failed.text,
          (id) => ({
            id,
            kind: 'note',
            tone: 'error',
            title: 'No se pudo registrar',
            body: result.error ?? 'Inténtalo de nuevo.',
          }),
          failed.candidate,
        )
        hapticNotification('error')
      }
    },
    [appendPair, execute, reviewPayment],
  )

  const respondSync = useCallback(
    (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec, turnId?: string) => {
      // A frozen card passes the query that produced it, so its chips patch
      // that query even after newer ones replaced lastQueryRef.
      const source = sourceQuery ?? lastQueryRef.current ?? interpretationRef.current?.query
      if (!source) return

      const query =
        patch?.period || patch?.compare
          ? withPayPeriods(
              { ...source, ...patch },
              stateRef.current,
              sourceQuery?.period?.id === 'this_semimonth'
                ? sourceQuery.period.endISO
                : todayISORef.current,
              preferencesRef.current.payCycleDays,
            )
          : patch
            ? { ...source, ...patch }
            : source
      if (turnId && patch && isAnswerFilter(source, patch)) {
        refreshAnswer(turnId, query)
        return
      }
      const answer = buildAnswerWithBudgets(query)
      const typed = inputValueRef.current.trim()
      const typedLabel = typed || 'Consulta'
      let label = typedLabel
      if (patch) {
        const patchLabel = queryPatchLabel(patch)
        // Frozen cards label the turn from the patch alone; live preview and
        // chips without a source query keep the typed text for context.
        const hasFrozenSource = sourceQuery !== undefined || lastQueryRef.current !== null
        label = hasFrozenSource ? patchLabel : `${typedLabel} · ${patchLabel}`
      }

      appendAnswerPair(label, answer, query)
      setInput('')
      setInterpretation(null)
      inputRef.current?.blur()
    },
    [appendAnswerPair, buildAnswerWithBudgets, refreshAnswer, setInput],
  )

  const applySuggestion = useCallback(
    (turnId: string, patch: Partial<QuerySpec>) => {
      if (localPendingTextRef.current !== null) return
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return
      if (
        turn.answer.kind === 'clarify' &&
        patch.kind !== undefined &&
        patch.kind !== turn.query.kind
      ) {
        const fresh = patch as QuerySpec
        const answer = buildAnswerWithBudgets(fresh)
        appendAnswerPair(queryPatchLabel(patch), answer, fresh)
        setInput('')
        setInterpretation(null)
        inputRef.current?.blur()
        return
      }
      respondSync(patch, turn.query, turnId)
    },
    [appendAnswerPair, buildAnswerWithBudgets, respondSync, setInput],
  )

  /**
   * Sending a weak lexical message can use Gemini (BYOK) or the opt-in
   * on-device model; the synchronous lexical path stays untouched otherwise.
   */
  const respond = useCallback(
    (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => {
      if (localPendingTextRef.current !== null) return
      if (patch === undefined) {
        const typed = inputValueRef.current.trim()
        const prefetched =
          localPreviewRef.current !== null && localPreviewRef.current.text === typed
            ? localPreviewRef.current
            : null
        const current =
          prefetched?.interpretation ??
          (typed !== '' ? interpretNow(typed) : interpretationRef.current)
        if (
          prefetched === null &&
          typed !== '' &&
          current !== null &&
          startAsyncFallback(typed, current, () => respondSync(undefined, sourceQuery))
        ) {
          return
        }
        if (prefetched !== null && sourceQuery === undefined && prefetched.interpretation.query) {
          respondSync(undefined, prefetched.interpretation.query)
          return
        }
      }
      respondSync(patch, sourceQuery)
    },
    [interpretNow, respondSync, startAsyncFallback],
  )

  const markPaid = useCallback(
    function mark(turnId: string, event: AnswerEvent, confirmed?: string): void {
      if (event.source !== 'rule' || event.key.trim() === '') return
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return

      const existingInline = turn.inlinePaid?.[event.key]
      if (existingInline && event.recordStatus === 'paid') {
        const undone = undoReceipt(existingInline.receipt)
        if (!undone.ok) {
          appendNote({
            tone: 'warning',
            title: 'No se pudo deshacer',
            body: undone.error ?? 'Revisa el movimiento.',
          })
          hapticNotification('error')
          return
        }
        pendingSyncTurnIdsRef.current.add(turnId)
        setTurns((prev) =>
          prev.map((item) => {
            if (item.id === turnId && item.kind === 'answer') {
              const nextInline = { ...item.inlinePaid }
              delete nextInline[event.key]
              return {
                ...item,
                answer: revertInlineEventPaid(item.answer, event.key, existingInline.wasOverdue),
                inlinePaid: Object.keys(nextInline).length > 0 ? nextInline : undefined,
              }
            }
            if (
              item.kind === 'receipt' &&
              !item.undone &&
              occurrenceKeyForUndo(item.receipt.undo) === event.key
            ) {
              return {
                ...item,
                undone: true,
                receipt: {
                  ...item.receipt,
                  undoneDetail: 'También se revirtió el pago vinculado.',
                },
              }
            }
            return item
          }),
        )
        hapticNotification('success')
        return
      }

      if (event.recordStatus !== 'pending') return

      const before = currentFinancialState()
      const result = pay(event.key, event.amount, undefined, confirmed)
      if (reviewPayment(result, (key) => mark(turnId, event, key))) return
      if (!result.ok || !result.receipt) {
        appendNote({
          tone: 'error',
          title: 'No se pudo registrar',
          body: result.error ?? 'Revisa el pago.',
        })
        hapticNotification('error')
        return
      }
      const paymentReceipt = result.receipt
      pendingSyncTurnIdsRef.current.add(turnId)
      setTurns((prev) =>
        prev.map((item) => {
          if (item.id === turnId && item.kind === 'answer') {
            return {
              ...item,
              answer: applyInlineEventPaid(item.answer, event.key),
              inlinePaid: {
                ...item.inlinePaid,
                [event.key]: {
                  receipt: paymentReceipt,
                  wasOverdue: event.overdue === true,
                },
              },
            }
          }
          // If the same occurrence had a registration receipt, keep it in sync so
          // paying from the card never leaves a stale "Marcar pagado" action.
          if (item.kind !== 'receipt' || item.receipt.markPaid === undefined) return item
          if (item.receipt.markPaid.occurrenceKey !== event.key) return item
          if (item.historical || item.undone || !isMovementReceiptCurrent(before, item.receipt))
            return item
          return {
            ...item,
            refreshTurnId: turnId,
            receipt: stamp(
              receiptAfterPayment(
                item.receipt,
                item.receipt.markPaid.ruleId,
                item.receipt.markPaid.occurrenceKey,
              ),
            ),
          }
        }),
      )
      hapticNotification('success')
    },
    [appendNote, currentFinancialState, pay, reviewPayment, stamp, undoReceipt],
  )

  const markReceiptPaid = useCallback(
    function mark(turnId: string, confirmed?: string): void {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone || turn.historical || !turn.receipt.markPaid) {
        return
      }
      const { ruleId, occurrenceKey } = turn.receipt.markPaid
      if (!isMovementReceiptCurrent(currentFinancialState(), turn.receipt)) return
      const result = pay(occurrenceKey, undefined, undefined, confirmed)
      if (reviewPayment(result, (key) => mark(turnId, key))) return
      if (!result.ok) {
        appendNote({
          tone: 'error',
          title: 'No se pudo registrar',
          body: result.error ?? 'Revisa el pago.',
        })
        hapticNotification('error')
        return
      }
      const paidReceipt = stamp(receiptAfterPayment(turn.receipt, ruleId, occurrenceKey))
      const latestAnswer = [...turnsRef.current].reverse().find((item) => item.kind === 'answer')
      if (latestAnswer?.kind === 'answer') {
        pendingRefreshRef.current = { turnId: latestAnswer.id, query: latestAnswer.query }
      }

      setTurns((prev) =>
        prev.map((item) => {
          if (item.id !== turnId || item.kind !== 'receipt') return item
          return {
            ...item,
            ...(latestAnswer?.kind === 'answer' ? { refreshTurnId: latestAnswer.id } : {}),
            receipt: paidReceipt,
          }
        }),
      )
      hapticNotification('success')
    },
    [appendNote, currentFinancialState, pay, reviewPayment, stamp],
  )

  // Answers and natural-language payments share the same confirmation and undo.
  const fromAnswer = useCallback(
    (turnId: string, draft: SettlementDraft) => {
      if (inputValueRef.current.trim() || pendingSettlement) {
        appendNote({
          title: 'Hay un borrador abierto',
          body: 'Termina de revisarlo o cancélalo antes de iniciar otro pago.',
        })
        return
      }
      setPendingSettlement({ ...draft, refreshTurnId: turnId })
    },
    [appendNote, pendingSettlement],
  )

  const collectReceivable = useCallback(
    (turnId: string, row: AnswerReceivableRow) =>
      fromAnswer(turnId, {
        direction: 'collect',
        targetId: row.receivableId,
        party: row.debtor,
        amount: row.amount,
        dateISO: todayISORef.current,
        affectsCash: true,
      }),
    [fromAnswer],
  )

  const undoReceivable = useCallback(
    (turnId: string, receivableId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return
      const target = turn.inlineCollections?.[receivableId]
      if (!target) return
      const undone = undoReceipt(target.receipt)
      if (!undone.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo deshacer',
          body: undone.error ?? 'Revisa el cobro.',
        })
        hapticNotification('error')
        return
      }
      pendingSyncTurnIdsRef.current.add(turnId)
      setTurns((prev) =>
        prev.map((item) => {
          if (item.id !== turnId || item.kind !== 'answer' || !item.inlineCollections) return item
          const revertedParts: Array<{ id: string; collectedAmount: number; partial: boolean }> = []
          const nextCollections: Record<string, InlineCollectionEntry> = {}
          for (const [id, entry] of Object.entries(item.inlineCollections)) {
            if (entry.receipt === target.receipt) {
              revertedParts.push({
                id,
                collectedAmount: entry.collectedAmount,
                partial: entry.partial,
              })
            } else {
              nextCollections[id] = entry
            }
          }
          return {
            ...item,
            answer: revertInlineReceivableCollection(item.answer, revertedParts),
            inlineCollections:
              Object.keys(nextCollections).length > 0 ? nextCollections : undefined,
          }
        }),
      )
      hapticNotification('success')
    },
    [appendNote, undoReceipt],
  )

  const payDebt = useCallback(
    (turnId: string, debtId: string, dateISO: string) =>
      fromAnswer(turnId, {
        direction: 'pay',
        targetId: debtId,
        mode: 'installment',
        expectedDueDateISO: dateISO,
        dateISO: todayISORef.current,
        affectsCash: true,
      }),
    [fromAnswer],
  )

  const undoDebtPayment = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer' || !turn.inlineDebtPayment) return
      const undone = undoReceipt(turn.inlineDebtPayment.receipt)
      if (!undone.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo deshacer',
          body: undone.error ?? 'Revisa el pago.',
        })
        hapticNotification('error')
        return
      }
      pendingRefreshRef.current = { turnId, query: turn.query }
      hapticNotification('success')
    },
    [appendNote, undoReceipt],
  )

  const transferFromHandoff = useCallback(
    (prefill: TransferHandoffPrefill) => {
      const amount = prefill.amount
      if (amount === undefined || amount <= 0) {
        appendNote({
          tone: 'warning',
          title: 'Falta el monto',
          body: 'Indica cuánto quieres transferir.',
        })
        hapticNotification('error')
        return
      }

      // A destination is never invented: without one the user picks it in
      // the handoff card or completes the transfer in the form.
      if (prefill.to === undefined) {
        appendNote({
          tone: 'warning',
          title: 'Falta el destino',
          body: 'Elige el bolsillo que recibirá el dinero.',
        })
        hapticNotification('error')
        return
      }
      const from: PocketId = prefill.from ?? OPERATING_POCKET_ID
      const to: PocketId = prefill.to
      if (to === from) {
        appendNote({
          tone: 'warning',
          title: 'Elige otro destino',
          body: 'Elige un bolsillo distinto al de origen.',
        })
        hapticNotification('error')
        return
      }
      const result = transferBetweenPockets({ from, to, amount })
      if (!result.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo transferir',
          body: result.error ?? 'Inténtalo de nuevo.',
        })
        hapticNotification('error')
        return
      }

      setInput('')
      setInterpretation(null)
      const title = pocketDisplayLabelById(stateRef.current, from)
      const destination = pocketDisplayLabelById(stateRef.current, to)
      const direction = `${title} → ${destination}`
      appendReceipt(
        {
          summary: `Transferencia · ${direction}`,
          operation: { label: 'Transferencia', title, destination, amount },
          undo: { kind: 'reverse_transfer', from, to, amount },
        },
        `${formatCOP(amount)} · ${direction}`,
      )
      hapticNotification('success')
    },
    [appendNote, appendReceipt, setInput, transferBetweenPockets],
  )

  transferFromHandoffRef.current = transferFromHandoff

  const undo = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone || turn.historical) return

      const result = undoReceipt(turn.receipt)
      if (!result.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo deshacer',
          body: result.error ?? 'Revisa el movimiento.',
        })
        hapticNotification('error')
        return
      }
      const patternId = learnedPatternByReceiptTurnRef.current.get(turnId)
      if (patternId !== undefined) {
        cloudAssistantRef.current.forgetLearnedPattern(patternId)
        learnedPatternByReceiptTurnRef.current.delete(turnId)
      }
      const aliasIds = learnedAliasIdsByReceiptTurnRef.current.get(turnId)
      if (aliasIds !== undefined) {
        for (const aliasId of aliasIds) {
          cloudAssistantRef.current.forgetPersonalAlias(aliasId)
        }
        learnedAliasIdsByReceiptTurnRef.current.delete(turnId)
      }
      const refreshedTurn = turn.refreshTurnId
        ? turnsRef.current.find((item) => item.id === turn.refreshTurnId)
        : undefined
      if (refreshedTurn?.kind === 'answer') {
        pendingRefreshRef.current = { turnId: refreshedTurn.id, query: refreshedTurn.query }
      }

      const occurrenceKey = occurrenceKeyForUndo(turn.receipt.undo)
      setTurns((prev) =>
        prev.map((item) => {
          if (item.kind !== 'receipt' || item.undone) return item
          if (item.id === turnId) return { ...item, undone: true }
          // A payment can appear in more than one receipt (registration plus
          // card action). Undo all of them together.
          if (
            occurrenceKey !== undefined &&
            occurrenceKeyForUndo(item.receipt.undo) === occurrenceKey
          ) {
            return {
              ...item,
              undone: true,
              receipt: { ...item.receipt, undoneDetail: 'También se revirtió el pago vinculado.' },
            }
          }
          return item
        }),
      )
      hapticNotification('success')
    },
    [undoReceipt, appendNote],
  )

  const clearReceiptFlight = useCallback((turnId: string) => {
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id === turnId && turn.kind === 'receipt' && turn.enterFrom !== undefined
          ? { ...turn, enterFrom: undefined }
          : turn,
      ),
    )
  }, [])

  const loadPreviousHistory = useCallback(() => {
    const entry = chatHistory.entries.find((item) => !shownHistoryIdsRef.current.includes(item.id))
    if (entry === undefined) return false
    const conversation = chatHistory.getArchived(entry.id)
    if (conversation === null) return false
    const rebuilt = fromStoredTurns(
      conversation.turns,
      buildAnswerWithBudgets,
      stateRevisionRef.current,
      { historical: true, triageRevision: triageRevisionRef.current },
    )
    setHistoryBlocks((prev) => [
      { id: conversation.id, updatedAtISO: conversation.updatedAtISO, turns: rebuilt },
      ...prev,
    ])
    const nextShown = [...shownHistoryIdsRef.current, entry.id]
    shownHistoryIdsRef.current = nextShown
    setShownHistoryIds(nextShown)
    return true
  }, [buildAnswerWithBudgets, chatHistory.entries, chatHistory.getArchived])

  const clear = useCallback(() => {
    setPendingSettlement(undefined)
    // A model answer for the cleared conversation must never land later.
    localRequestRef.current += 1
    cancelCloudPrefetch()
    lastPrefetchedTextRef.current = null
    cloudAbortRef.current?.abort()
    cloudAbortRef.current = null
    localPendingTextRef.current = null
    setLocalInferring(false)
    setInferringSource(null)
    chatHistory.archiveActive(toStoredTurns(turnsRef.current))
    skipNextSaveRef.current = true
    turnPrefixRef.current = createTurnPrefix()
    turnCounter.current = 0
    setTurns([])
    setHistoryBlocks([])
    shownHistoryIdsRef.current = []
    setShownHistoryIds([])
    setInput('')
    setInterpretation(null)
    setBankResult(null)
    lastQueryRef.current = null
    queryHistoryRef.current = []
    pendingRefreshRef.current = null
    pendingSyncTurnIdsRef.current.clear()
    committedTextRef.current = null
    retryByTurnRef.current.clear()
    amountPicksRef.current = {}
    setAmountPicks({})
    inputRef.current?.blur()
  }, [cancelCloudPrefetch, chatHistory.archiveActive, setInput])

  const resumeHistory = useCallback(
    (id: string) => {
      const conversation = chatHistory.resumeArchived(id)
      if (conversation === null) return false
      setPendingSettlement(undefined)
      localRequestRef.current += 1
      cancelCloudPrefetch()
      lastPrefetchedTextRef.current = null
      cloudAbortRef.current?.abort()
      cloudAbortRef.current = null
      localPendingTextRef.current = null
      setLocalInferring(false)
      setInferringSource(null)
      const rebuilt = fromStoredTurns(
        conversation.turns,
        buildAnswerWithBudgets,
        stateRevisionRef.current,
        { triageRevision: triageRevisionRef.current },
      )
      const restored = restoreQueryContext(rebuilt)
      skipNextSaveRef.current = true
      turnPrefixRef.current = createTurnPrefix()
      turnCounter.current = 0
      setTurns(rebuilt)
      setHistoryBlocks([])
      shownHistoryIdsRef.current = []
      setShownHistoryIds([])
      setInput('')
      setInterpretation(null)
      setBankResult(null)
      lastQueryRef.current = restored.lastQuery
      queryHistoryRef.current = restored.history
      pendingRefreshRef.current = null
      committedTextRef.current = null
      retryByTurnRef.current.clear()
      amountPicksRef.current = {}
      setAmountPicks({})
      return true
    },
    [buildAnswerWithBudgets, cancelCloudPrefetch, chatHistory.resumeArchived, setInput],
  )

  const clearArchivedHistory = useCallback(
    (id?: string) => {
      chatHistory.clearArchived(id)
      setHistoryBlocks((blocks) =>
        id === undefined ? [] : blocks.filter((block) => block.id !== id),
      )
      shownHistoryIdsRef.current =
        id === undefined ? [] : shownHistoryIdsRef.current.filter((item) => item !== id)
      setShownHistoryIds(shownHistoryIdsRef.current)
    },
    [chatHistory.clearArchived],
  )

  const hasPendingFresh =
    pendingSyncTurnIdsRef.current.size > 0 || pendingRefreshRef.current !== null
  const pendingFreshTurnIds: ReadonlySet<string> | undefined = hasPendingFresh
    ? new Set([
        ...pendingSyncTurnIdsRef.current,
        ...(pendingRefreshRef.current ? [pendingRefreshRef.current.turnId] : []),
      ])
    : undefined

  return {
    turns,
    settlement,
    changeSettlement,
    cancelSettlement,
    confirmSettlement,
    input,
    setInput,
    interpretation: effectiveInterpretation,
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
    localOrigin: localPreviewValid !== null,
    gateNotice,
    foreignCurrency,
    retryNote,
    pickAmount,
    amountPickFor,
    hasUsefulParse: usefulParse,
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
    historyEntries: chatHistory.entries,
    historyBlocks,
    loadPreviousHistory,
    resumeHistory,
    clearArchivedHistory,
    hasMoreHistory,
    inputRef,
    focusInput,
  }
}
