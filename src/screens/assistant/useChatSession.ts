import type { TextInputRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Interpretation, interpretChatMessage } from '../../domain/chat/interpret'
import { buildAnswer } from '../../domain/chat/query/engine'
import type {
  AnswerEvent,
  AnswerReceivableRow,
  ChatAnswer,
  QueryReferenceKind,
  QuerySpec,
  TriageSnapshot,
} from '../../domain/chat/query/types'
import type { ChatReceipt, ChatUndo } from '../../domain/chat/receipt'
import { MAX_CONVERSATION_TURNS } from '../../domain/chat/session'
import type { ChatCandidate, ChatSlot, TransferHandoffPrefill } from '../../domain/chat/types'
import { EXECUTION_SCORE_THRESHOLD } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { looksLikeBankMessage } from '../../domain/inbox/looksLike'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import type { EngineResult } from '../../domain/inbox/types'
import { applyChatFallback, shouldFallbackChat } from '../../domain/localModel'
import { activePockets, OPERATING_POCKET_ID, pocketDisplayLabelById } from '../../domain/pockets'
import type { PocketId } from '../../domain/types'
import { useChatActions } from '../../state/chatActions'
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
import type { AssistantTurn, ChatHistoryBlock } from './chatSessionTypes'
import {
  applyInlineOverrideToCandidate,
  type ChatCardFlight,
  type InlineDraftOverride,
} from './components/chatLayout'
import { movementCardModel } from './components/movementCard'

export { hasUsefulParse, missingSlotCopy } from './chatSessionCopy'
export type { AssistantTurn } from './chatSessionTypes'

export interface ChatSession {
  turns: AssistantTurn[]
  input: string
  setInput: (text: string) => void
  interpretation: Interpretation | null
  /** Bank engine result when the pasted text looks like a bank message. */
  bankResult: EngineResult | null
  topCandidate: ChatCandidate | undefined
  batchCandidates: ChatCandidate[]
  alternatives: ChatCandidate[]
  canCommit: boolean
  missing: ChatSlot[]
  hasUsefulParse: boolean
  commit: (candidate?: ChatCandidate, enterFrom?: ChatCardFlight) => void
  commitBatch: (
    candidates: readonly ChatCandidate[],
    options?: {
      registerOnly?: boolean
      userText?: string
      answer?: ChatAnswer
      query?: QuerySpec
    },
  ) => void
  respond: (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => void
  markPaid: (turnId: string, event: AnswerEvent) => void
  markReceiptPaid: (turnId: string) => void
  collectReceivable: (turnId: string, row: AnswerReceivableRow) => void
  payDebt: (turnId: string, debtId: string, dateISO: string) => void
  transferFromHandoff: (prefill: TransferHandoffPrefill) => void
  /** Stores an inline-editor override for a candidate; survives the 80ms reparse. */
  setInlineOverrideForCandidate: (candidate: ChatCandidate, override: InlineDraftOverride) => void
  /** Clears input and preview after the movement was saved from the form. */
  dismissPreviewAfterFormSave: () => void
  refreshAnswer: (turnId: string) => void
  undo: (turnId: string) => void
  clear: () => void
  clearReceiptFlight: (turnId: string) => void
  appendReceipts: (itemIds: string[]) => void
  /** Archived conversations available to resume from the history sheet. */
  historyEntries: ReturnType<typeof useChatHistory>['entries']
  /** Read-only archived messages shown above the active conversation. */
  historyBlocks: ChatHistoryBlock[]
  /** Loads the next older archived conversation; false when none remain. */
  loadPreviousHistory: () => boolean
  /** Reopens a specific archived conversation as the active one. */
  resumeHistory: (id: string) => boolean
  /** Clears all archived conversations while keeping the active one. */
  clearArchivedHistory: () => void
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

/**
 * Override key derived from the stable base identity (intent|amount|title)
 * plus the typed text. Inline adjustments never change those fields, so the
 * same key resolves for both the base and the overridden candidate without
 * mutating any ref map during render.
 */
function baseInlineOverrideKey(candidate: ChatCandidate, text: string): string {
  return `${candidate.intent}|${candidate.draft.amount ?? ''}|${candidate.draft.title ?? ''}::${text.trim()}`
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
  if (isExecutableChatCandidate(interpretation.candidates[0])) return true
  if (interpretation.answer !== undefined && interpretation.query !== undefined) return true
  return interpretation.parsed.handoff !== undefined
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
  const {
    toggleOccurrencePaid,
    markReceivableCollected,
    payDebtInstallment,
    transferBetweenPockets,
  } = useFinancialActions()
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
      buildAnswer(query, stateRef.current, todayISORef.current, fullYearProjectionRef.current, {
        budgets: preferencesRef.current.budgets,
        triage: triageRef.current,
      }),
    [],
  )
  const { execute, undo: undoReceipt } = useChatActions()

  const localModel = useLocalModel()
  // Async inference reads the latest model availability without making every
  // callback depend on download/status churn.
  const localModelRef = useRef(localModel)
  localModelRef.current = localModel
  const mountedRef = useRef(true)
  /** Invalidates an in-flight local inference after clear/unmount/new send. */
  const localRequestRef = useRef(0)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      localRequestRef.current += 1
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
            buildAnswer(query, state, todayISO, fullYearProjection, {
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
  const [inlineOverrides, setInlineOverrides] = useState<Record<string, InlineDraftOverride>>({})
  const [turns, setTurns] = useState<AssistantTurn[]>(() => initialTurnsRef.current ?? [])
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null)
  const [bankResult, setBankResult] = useState<EngineResult | null>(null)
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
  const pendingRefreshRef = useRef<{ turnId: string; query: QuerySpec } | null>(null)
  const inputValueRef = useRef('')
  const interpretationRef = useRef<Interpretation | null>(null)
  const stateRevisionRef = useRef(stateRevision)
  const topCandidateRef = useRef<ChatCandidate | undefined>(undefined)
  const transferFromHandoffRef = useRef<ChatSession['transferFromHandoff'] | null>(null)
  const inlineOverridesRef = useRef(inlineOverrides)
  inlineOverridesRef.current = inlineOverrides
  const committedTextRef = useRef<string | null>(null)
  /** Skips the mount save and the save that follows a conversation load. */
  const skipNextSaveRef = useRef(false)
  const savedTurnsRef = useRef<AssistantTurn[] | null>(null)
  const input = rawInput
  const setInput = useCallback((nextText: string) => {
    committedTextRef.current = null
    setRawInput(nextText)
  }, [])
  turnsRef.current = turns
  inputValueRef.current = input
  interpretationRef.current = interpretation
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

  const interpretNow = useCallback(
    (text: string) =>
      interpretChatMessage(text, {
        state: stateRef.current,
        todayISO: todayISORef.current,
        projection: fullYearProjectionRef.current,
        budgets: preferencesRef.current.budgets,
        triage: triageRef.current,
        lastQuery: lastQueryRef.current ?? undefined,
        queryHistory: queryHistoryRef.current.length > 0 ? queryHistoryRef.current : undefined,
      }),
    [],
  )

  useEffect(() => {
    if (input.trim() === '') {
      setInterpretation(null)
      setBankResult(null)
      return
    }

    const timer = setTimeout(() => {
      const currentTodayISO = todayISORef.current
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
  }, [input, interpretNow])

  /** Applies the stored override for a freshly parsed candidate, if any. */
  const withInlineOverride = useCallback((candidate: ChatCandidate, text: string) => {
    const key = baseInlineOverrideKey(candidate, text)
    return applyInlineOverrideToCandidate(candidate, inlineOverridesRef.current[key])
  }, [])

  /** Removes stored overrides by key (after a successful commit). */
  const removeInlineOverrides = useCallback((keys: Iterable<string>) => {
    const removals = [...keys]
    if (removals.length === 0) return
    const next = { ...inlineOverridesRef.current }
    for (const key of removals) delete next[key]
    inlineOverridesRef.current = next
    setInlineOverrides(next)
  }, [])

  const setInlineOverrideForCandidate = useCallback(
    (candidate: ChatCandidate, override: InlineDraftOverride) => {
      const key = baseInlineOverrideKey(candidate, inputValueRef.current)
      setInlineOverrides((prev) => {
        const next = { ...prev, [key]: { ...prev[key], ...override } }
        inlineOverridesRef.current = next
        return next
      })
    },
    [],
  )

  const isChained = (interpretation?.steps?.length ?? 0) >= 2
  const visibleCandidates: ChatCandidate[] = (interpretation?.candidates ?? []).map((candidate) =>
    withInlineOverride(candidate, input),
  )
  const batchCandidates: ChatCandidate[] = isChained
    ? visibleCandidates.filter(
        (candidate) =>
          candidate.score >= EXECUTION_SCORE_THRESHOLD && candidate.missing.length === 0,
      )
    : []
  const hasBatch = batchCandidates.length >= 2
  const topCandidate: ChatCandidate | undefined = visibleCandidates[0]
  topCandidateRef.current = topCandidate
  const alternatives = hasBatch ? [] : visibleCandidates.slice(1)
  // Without a candidate the parsed slots are the real missing ones.
  const missing = topCandidate?.missing ?? interpretation?.parsed.missing ?? []
  const canCommit =
    hasBatch ||
    Boolean(topCandidate && topCandidate.score >= EXECUTION_SCORE_THRESHOLD && missing.length === 0)
  const usefulParse = interpretation ? hasUsefulParse(interpretation.parsed, input) : false

  const appendPair = useCallback(
    (userText: string, toResultTurn: (id: string) => AssistantTurn) => {
      const userTurn: AssistantTurn = {
        id: nextTurnId(),
        kind: 'user',
        text: userText,
      }
      const resultTurn = toResultTurn(nextTurnId())
      setTurns((prev) => [...prev, userTurn, resultTurn].slice(-MAX_CONVERSATION_TURNS))
    },
    [nextTurnId],
  )

  /** User message only; the result turn arrives later (async local fallback). */
  const appendUserTurn = useCallback(
    (text: string) => {
      const turn: AssistantTurn = { id: nextTurnId(), kind: 'user', text }
      setTurns((prev) => [...prev, turn].slice(-MAX_CONVERSATION_TURNS))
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
        ...((query.kind === 'inbox' || query.kind === 'receipts') &&
        triageRevisionRef.current !== undefined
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
   * Renders a validated local-model interpretation with the same turn shapes
   * as the lexical send flow. Returns false when there is nothing to show.
   */
  const applyLocalInterpretation = useCallback(
    (text: string, fallback: Interpretation): boolean => {
      const top = fallback.candidates[0]
      if (isExecutableChatCandidate(top)) {
        const chosen = withInlineOverride(top, text)
        if (committedTextRef.current === text) return true
        committedTextRef.current = text

        const result = execute(chosen)
        const receipt = result.receipt
        if (result.ok && receipt) {
          removeInlineOverrides([baseInlineOverrideKey(chosen, text)])
          lastQueryRef.current = null
          appendPair(text, (id) => ({
            id,
            kind: 'receipt',
            receipt,
            label: chosen.label,
            undone: false,
            movement: movementCardModel(
              chosen,
              todayISORef.current,
              activePockets(stateRef.current),
            ),
          }))
        } else {
          lastQueryRef.current = null
          appendPair(text, (id) => ({
            id,
            kind: 'note',
            tone: 'error',
            title: 'No se pudo registrar',
            body: result.error ?? 'Revisa los datos e inténtalo de nuevo.',
          }))
        }
        setRawInput('')
        setInterpretation(null)
        focusInput()
        return true
      }

      if (fallback.answer !== undefined && fallback.query !== undefined) {
        appendAnswerPair(text, fallback.answer, fallback.query, fallback.reference)
        setInput('')
        setInterpretation(null)
        focusInput()
        return true
      }

      const handoff = fallback.parsed.handoff
      if (handoff === undefined) return false

      // A transfer with both endpoints is executable, exactly like the send
      // arrow does for a lexical transfer handoff.
      const transfer = transferFromHandoffRef.current
      if (
        handoff.intent === 'transfer_pockets' &&
        transfer !== null &&
        handoff.prefill.amount !== undefined &&
        handoff.prefill.amount > 0 &&
        handoff.prefill.to !== undefined
      ) {
        appendUserTurn(text)
        transfer(handoff.prefill)
        setInput('')
        setInterpretation(null)
        focusInput()
        return true
      }

      const copy =
        handoff.intent === 'create_debt'
          ? {
              title: 'Deuda detectada',
              body: `${handoff.label}. Ábrela desde Deudas para completarla.`,
            }
          : handoff.intent === 'create_receivable'
            ? {
                title: 'Por cobrar detectado',
                body: `${handoff.label}. Ábrelo desde Deudas → Por cobrar para completarlo.`,
              }
            : {
                title: 'Transferencia detectada',
                body: `${handoff.label}. Indica el monto y los bolsillos para transferir.`,
              }
      appendPair(text, (id) => ({ id, kind: 'note', title: copy.title, body: copy.body }))
      setInput('')
      setInterpretation(null)
      focusInput()
      return true
    },
    [
      appendAnswerPair,
      appendPair,
      appendUserTurn,
      execute,
      focusInput,
      removeInlineOverrides,
      setInput,
      withInlineOverride,
    ],
  )

  const localPendingTextRef = useRef<string | null>(null)

  /**
   * Opt-in last resort: asks the on-device model only when the lexical engine
   * produced nothing executable, and only on send. Never on keystrokes.
   */
  const startLocalFallback = useCallback(
    (text: string, current: Interpretation, onLexicalFallback: () => void): boolean => {
      const model = localModelRef.current
      if (text === '' || !model.enabled || !model.status.installed) return false
      if (!shouldFallbackChat(current)) return false
      // Deduplicate rapid double-taps on Send while an inference for the same
      // text is already queued/running on the single native FIFO thread.
      if (localPendingTextRef.current === text) return true

      const requestId = localRequestRef.current + 1
      localRequestRef.current = requestId
      localPendingTextRef.current = text
      const pocketNames = activePockets(stateRef.current).map((pocket) => pocket.name)

      let request: Promise<string | null>
      try {
        request = model.inferChat(text, todayISORef.current, pocketNames)
      } catch {
        localPendingTextRef.current = null
        return false
      }

      void request
        .then((rawJson) => {
          if (requestId === localRequestRef.current) localPendingTextRef.current = null
          if (!mountedRef.current || requestId !== localRequestRef.current) return
          // The user edited or cleared the message: the live preview belongs
          // to the new text, so a stale answer must not land in the chat.
          if (inputValueRef.current.trim() !== text) return
          const fallback =
            rawJson === null || rawJson.trim() === ''
              ? null
              : applyChatFallback(rawJson, current, {
                  state: stateRef.current,
                  todayISO: todayISORef.current,
                  projection: fullYearProjectionRef.current,
                })
          if (fallback === null || !isUsefulLocalInterpretation(fallback)) {
            model.recordMiss({
              task: 'CHAT',
              text,
              lexicalIntent: current.parsed.intent,
              modelOutput: rawJson ?? 'null',
              todayISO: todayISORef.current,
            })
            onLexicalFallback()
            return
          }
          if (!applyLocalInterpretation(text, fallback)) onLexicalFallback()
        })
        .catch(() => {
          if (requestId === localRequestRef.current) localPendingTextRef.current = null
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
    [applyLocalInterpretation],
  )

  // A payment updates the store asynchronously. Recompute the frozen answer on
  // the next state pass so the card reflects the new paid/registered reality.
  useEffect(() => {
    const pending = pendingRefreshRef.current
    if (!pending) return
    pendingRefreshRef.current = null
    const answer = buildAnswerWithBudgets(pending.query)
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id === pending.turnId && turn.kind === 'answer'
          ? {
              ...turn,
              answer,
              stateRevision,
              ...((pending.query.kind === 'inbox' || pending.query.kind === 'receipts') &&
              triageRevisionRef.current !== undefined
                ? { triageRevision: triageRevisionRef.current }
                : {}),
            }
          : turn,
      ),
    )
  }, [buildAnswerWithBudgets, state, stateRevision, todayISO, fullYearProjection])

  const refreshAnswer = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return
      const answer = buildAnswerWithBudgets(turn.query)
      setTurns((prev) =>
        prev.map((item) =>
          item.id === turnId && item.kind === 'answer'
            ? {
                ...item,
                answer,
                stateRevision: stateRevisionRef.current,
                ...((item.query.kind === 'inbox' || item.query.kind === 'receipts') &&
                triageRevisionRef.current !== undefined
                  ? { triageRevision: triageRevisionRef.current }
                  : {}),
              }
            : item,
        ),
      )
    },
    [buildAnswerWithBudgets],
  )

  const dismissPreviewAfterFormSave = useCallback(() => {
    committedTextRef.current = null
    setRawInput('')
    setInterpretation(null)
    setBankResult(null)
    setInlineOverrides({})
    inlineOverridesRef.current = {}
  }, [])

  const commitBatch = useCallback(
    (
      candidates: readonly ChatCandidate[],
      options?: {
        registerOnly?: boolean
        userText?: string
        answer?: ChatAnswer
        query?: QuerySpec
      },
    ) => {
      if (candidates.length === 0) return
      const text = (options?.userText ?? inputValueRef.current).trim()
      if (text !== '' && committedTextRef.current === text) return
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
      const consumedOverrideKeys: string[] = []
      for (const item of candidates) {
        const effective: ChatCandidate =
          options?.registerOnly && item.intent === 'create_movement'
            ? { ...item, registrationMode: 'register' }
            : item
        const result = execute(effective)
        if (result.ok && result.receipt) {
          anySucceeded = true
          consumedOverrideKeys.push(baseInlineOverrideKey(item, text))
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
          })
        } else {
          nextTurns.push({
            id: nextTurnId(),
            kind: 'note',
            tone: 'error',
            title: 'No se pudo registrar',
            body: result.error ?? 'Revisa los datos e inténtalo de nuevo.',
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
          ...((options.query.kind === 'inbox' || options.query.kind === 'receipts') &&
          triageRevisionRef.current !== undefined
            ? { triageRevision: triageRevisionRef.current }
            : {}),
        })
      } else if (anySucceeded) {
        lastQueryRef.current = null
      }

      setTurns((prev) => [...prev, ...nextTurns].slice(-MAX_CONVERSATION_TURNS))
      if (anySucceeded) {
        removeInlineOverrides(consumedOverrideKeys)
        setRawInput('')
        setInterpretation(null)
      }
      focusInput()
    },
    [execute, focusInput, nextTurnId, removeInlineOverrides, rememberQuery],
  )

  const commit = useCallback(
    (candidate?: ChatCandidate, enterFrom?: ChatCardFlight) => {
      const text = inputValueRef.current.trim()
      if (text === '' && !candidate) return

      const current = candidate ? null : interpretNow(text)
      if (!candidate && (current?.steps?.length ?? 0) >= 2) {
        const executable = (current?.candidates ?? [])
          .map((item) => withInlineOverride(item, text))
          .filter((item) => item.score >= EXECUTION_SCORE_THRESHOLD && item.missing.length === 0)
        if (executable.length >= 2) {
          commitBatch(executable, {
            userText: text,
            answer: current?.answer,
            query: current?.query,
          })
          return
        }
      }

      const parsed = current?.parsed ?? interpretationRef.current?.parsed
      const freshTop = current?.candidates[0]
        ? withInlineOverride(current.candidates[0], text)
        : undefined
      const chosen = candidate
        ? withInlineOverride(candidate, text)
        : (freshTop ?? topCandidateRef.current)

      if (!chosen) {
        if (current?.answer && current.query) {
          appendAnswerPair(text, current.answer, current.query, current.reference)
          setInput('')
          setInterpretation(null)
          focusInput()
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
          focusInput()
        }
        // Sending is the only inference point: the opt-in local model gets a
        // chance when the lexical engine understood nothing usable.
        if (current !== null && startLocalFallback(text, current, finishUnavailable)) return
        finishUnavailable()
        return
      }

      if (chosen.score < EXECUTION_SCORE_THRESHOLD || chosen.missing.length > 0) {
        const finishMissing = () => {
          const slot = chosen.missing[0]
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
        if (current !== null && startLocalFallback(text, current, finishMissing)) return
        finishMissing()
        return
      }

      if (text !== '' && committedTextRef.current === text) return
      committedTextRef.current = text

      const result = execute(chosen)
      const receipt = result.receipt

      if (result.ok && receipt) {
        removeInlineOverrides([baseInlineOverrideKey(chosen, text)])
        lastQueryRef.current = null
        appendPair(text, (id) => ({
          id,
          kind: 'receipt',
          receipt,
          label: chosen.label,
          undone: false,
          movement: movementCardModel(chosen, todayISORef.current, activePockets(stateRef.current)),
          ...(enterFrom !== undefined ? { enterFrom } : {}),
        }))
        setRawInput('')
        setInterpretation(null)
        focusInput()
        return
      }

      lastQueryRef.current = null
      appendPair(text, (id) => ({
        id,
        kind: 'note',
        tone: 'error',
        title: 'No se pudo registrar',
        body: result.error ?? 'Inténtalo de nuevo.',
      }))
      setRawInput('')
    },
    [
      appendAnswerPair,
      appendPair,
      commitBatch,
      execute,
      focusInput,
      interpretNow,
      removeInlineOverrides,
      setInput,
      startLocalFallback,
      withInlineOverride,
    ],
  )

  const respondSync = useCallback(
    (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => {
      // A frozen card passes the query that produced it, so its chips patch
      // that query even after newer ones replaced lastQueryRef.
      const source = sourceQuery ?? lastQueryRef.current ?? interpretationRef.current?.query
      if (!source) return

      const query = patch ? { ...source, ...patch } : source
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
      focusInput()
    },
    [appendAnswerPair, buildAnswerWithBudgets, focusInput, setInput],
  )

  /**
   * Sending a weak lexical message can use the opt-in on-device model; the
   * synchronous lexical path stays untouched when no model is installed.
   */
  const respond = useCallback(
    (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => {
      if (patch === undefined) {
        const typed = inputValueRef.current.trim()
        const current = typed !== '' ? interpretNow(typed) : interpretationRef.current
        if (
          typed !== '' &&
          current !== null &&
          startLocalFallback(typed, current, () => respondSync(undefined, sourceQuery))
        ) {
          return
        }
      }
      respondSync(patch, sourceQuery)
    },
    [interpretNow, respondSync, startLocalFallback],
  )

  const markPaid = useCallback(
    (turnId: string, event: AnswerEvent) => {
      if (event.recordStatus !== 'pending') return
      if (event.source !== 'rule' || event.key.trim() === '') return
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return

      toggleOccurrencePaid(event.key, true)
      pendingRefreshRef.current = { turnId, query: turn.query }
      // If the same occurrence had a registration receipt, keep it in sync so
      // paying from the card never leaves a stale "Marcar pagado" action.
      setTurns((prev) =>
        prev.map((item) => {
          if (item.kind !== 'receipt' || item.receipt.markPaid === undefined) return item
          if (item.receipt.markPaid.occurrenceKey !== event.key) return item
          return {
            ...item,
            refreshTurnId: turnId,
            receipt: receiptAfterPayment(
              item.receipt,
              item.receipt.markPaid.ruleId,
              item.receipt.markPaid.occurrenceKey,
            ),
          }
        }),
      )
      // Rule occurrences are keyed `ruleId:YYYY-MM-DD`; the rule keeps the
      // receipt's edit action available while it still stands.
      const paymentReceipt: ChatReceipt = {
        summary: `Pagado · ${event.title}`,
        undo: { kind: 'unpay_occurrence', occurrenceKey: event.key },
      }
      const ruleId = event.key.slice(0, -11)
      if (ruleId !== '') paymentReceipt.ruleId = ruleId
      appendReceipt(
        paymentReceipt,
        `${event.title} · ${formatSpanishDate(event.dateISO, 'short')}`,
        turnId,
      )
    },
    [appendReceipt, toggleOccurrencePaid],
  )

  const markReceiptPaid = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone || turn.historical || !turn.receipt.markPaid) {
        return
      }
      const { ruleId, occurrenceKey } = turn.receipt.markPaid
      const latestAnswer = [...turnsRef.current].reverse().find((item) => item.kind === 'answer')
      if (latestAnswer?.kind === 'answer') {
        pendingRefreshRef.current = { turnId: latestAnswer.id, query: latestAnswer.query }
      }

      toggleOccurrencePaid(occurrenceKey, true)
      setTurns((prev) =>
        prev.map((item) => {
          if (item.id !== turnId || item.kind !== 'receipt') return item
          return {
            ...item,
            ...(latestAnswer?.kind === 'answer' ? { refreshTurnId: latestAnswer.id } : {}),
            receipt: receiptAfterPayment(item.receipt, ruleId, occurrenceKey),
          }
        }),
      )
    },
    [toggleOccurrencePaid],
  )

  const collectReceivable = useCallback(
    (turnId: string, row: AnswerReceivableRow) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      markReceivableCollected(row.receivableId, true, true)
      if (turn?.kind === 'answer') {
        pendingRefreshRef.current = { turnId, query: turn.query }
      }
      appendReceipt(
        {
          summary: `Cobrado · ${row.debtor} · ${row.title}`,
          undo: { kind: 'uncollect_receivable', receivableId: row.receivableId },
        },
        `${row.debtor} · ${row.title} · ${formatCOP(row.amount)}`,
        turnId,
      )
    },
    [appendReceipt, markReceivableCollected],
  )

  const payDebt = useCallback(
    (turnId: string, debtId: string, dateISO: string) => {
      const debt = stateRef.current.debts.find((item) => item.id === debtId)
      const debtName = debt?.name ?? 'Deuda'
      const installment = fullYearProjectionRef.current.timelineEvents.find(
        (event) =>
          event.source === 'debt' &&
          event.debtId === debtId &&
          event.dateISO === dateISO &&
          !event.paid &&
          !event.skipped,
      )
      const result = payDebtInstallment(debtId, dateISO)
      if (!result.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo pagar la cuota',
          body: result.error ?? 'Inténtalo de nuevo.',
        })
        return
      }

      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind === 'answer') {
        pendingRefreshRef.current = { turnId, query: turn.query }
      }
      const dateLabel = formatSpanishDate(dateISO, 'short')
      const label =
        installment === undefined
          ? `${debtName} · ${dateLabel}`
          : `${debtName} · ${dateLabel} · ${formatCOP(Math.abs(installment.amount))}`
      appendReceipt(
        {
          summary: `Cuota · ${debtName}`,
          undo: { kind: 'undo_debt_installment', debtId },
        },
        label,
        turnId,
      )
    },
    [appendNote, appendReceipt, payDebtInstallment],
  )

  const transferFromHandoff = useCallback(
    (prefill: TransferHandoffPrefill) => {
      const amount = prefill.amount
      if (amount === undefined || amount <= 0) {
        appendNote({
          tone: 'warning',
          title: 'Falta el monto',
          body: 'Indica cuánto quieres transferir e inténtalo de nuevo.',
        })
        return
      }

      // A destination is never invented: without one the user picks it in
      // the handoff card or completes the transfer in the form.
      if (prefill.to === undefined) {
        appendNote({
          tone: 'warning',
          title: 'Falta el bolsillo destino',
          body: 'Elige el bolsillo de destino o abre el formulario para completar la transferencia.',
        })
        return
      }
      const from: PocketId = prefill.from ?? OPERATING_POCKET_ID
      const to: PocketId = prefill.to
      if (to === from) {
        appendNote({
          tone: 'warning',
          title: 'Elige otro destino',
          body: 'El bolsillo destino debe ser distinto al de origen.',
        })
        return
      }
      const result = transferBetweenPockets({ from, to, amount })
      if (!result.ok) {
        appendNote({
          tone: 'warning',
          title: 'No se pudo transferir',
          body: result.error ?? 'Inténtalo de nuevo.',
        })
        return
      }

      setInput('')
      setInterpretation(null)
      const direction = `${pocketDisplayLabelById(stateRef.current, from)} → ${pocketDisplayLabelById(stateRef.current, to)}`
      appendReceipt(
        {
          summary: `Transferencia · ${direction}`,
          undo: { kind: 'reverse_transfer', from, to, amount },
        },
        `${formatCOP(amount)} · ${direction}`,
      )
    },
    [appendNote, appendReceipt, setInput, transferBetweenPockets],
  )

  transferFromHandoffRef.current = transferFromHandoff

  const undo = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone || turn.historical) return

      const refreshedTurn = turn.refreshTurnId
        ? turnsRef.current.find((item) => item.id === turn.refreshTurnId)
        : undefined
      if (refreshedTurn?.kind === 'answer') {
        pendingRefreshRef.current = { turnId: refreshedTurn.id, query: refreshedTurn.query }
      }

      const occurrenceKey = occurrenceKeyForUndo(turn.receipt.undo)
      undoReceipt(turn.receipt)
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
            return { ...item, undone: true }
          }
          return item
        }),
      )
    },
    [undoReceipt],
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
      (query) => buildAnswerWithBudgets(query),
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
    // A model answer for the cleared conversation must never land later.
    localRequestRef.current += 1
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
    committedTextRef.current = null
    setInlineOverrides({})
    inlineOverridesRef.current = {}
    inputRef.current?.blur()
  }, [chatHistory.archiveActive, setInput])

  const resumeHistory = useCallback(
    (id: string) => {
      const conversation = chatHistory.resumeArchived(id)
      if (conversation === null) return false
      localRequestRef.current += 1
      const rebuilt = fromStoredTurns(
        conversation.turns,
        (query) => buildAnswerWithBudgets(query),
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
      setInlineOverrides({})
      inlineOverridesRef.current = {}
      return true
    },
    [buildAnswerWithBudgets, chatHistory.resumeArchived, setInput],
  )

  const clearArchivedHistory = useCallback(() => {
    chatHistory.clearArchived()
    setHistoryBlocks([])
    shownHistoryIdsRef.current = []
    setShownHistoryIds([])
  }, [chatHistory.clearArchived])

  return {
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
    hasUsefulParse: usefulParse,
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
