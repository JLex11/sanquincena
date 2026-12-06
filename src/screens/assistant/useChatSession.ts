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
} from '../../domain/chat/query/types'
import type { ChatCandidate, ChatSlot, TransferHandoffPrefill } from '../../domain/chat/types'
import { EXECUTION_SCORE_THRESHOLD } from '../../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { looksLikeBankMessage } from '../../domain/inbox/looksLike'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import type { EngineResult } from '../../domain/inbox/types'
import type { PocketId } from '../../domain/types'
import type { ChatReceipt, ChatUndo } from '../../state/chatActions'
import { useChatActions } from '../../state/chatActions'
import { useFinancialStore } from '../../state/FinancialStore'
import {
  hasUsefulParse,
  missingSlotCopy,
  queryPatchLabel,
  unavailableIntentCopy,
} from './chatSessionCopy'
import type { ChatCardFlight } from './components/chatLayout'
import { type MovementCardModel, movementCardModel } from './components/movementCard'

export { hasUsefulParse, missingSlotCopy } from './chatSessionCopy'

export type AssistantTurn =
  | { id: string; kind: 'user'; text: string }
  | {
      id: string
      kind: 'receipt'
      receipt: ChatReceipt
      label: string
      undone: boolean
      /** Answer card refreshed after marking this receipt's occurrence paid. */
      refreshTurnId?: string
      /** Preview position when the receipt replaced it; drives the entry flight. */
      enterFrom?: ChatCardFlight
      /** Movement content kept from the preview so the receipt renders the same card. */
      movement?: MovementCardModel
    }
  | {
      id: string
      kind: 'answer'
      answer: ChatAnswer
      query: QuerySpec
      queryText: string
      /** Store revision used to compute this frozen answer. */
      stateRevision: number
      /** How this answer referred to an earlier query, when it did. */
      reference?: QueryReferenceKind
    }
  | {
      id: string
      kind: 'note'
      tone?: 'neutral' | 'warning' | 'error'
      title: string
      body: string
    }
  | {
      id: string
      kind: 'receipts'
      /** Queue items attached in this turn; the card reads their live state. */
      itemIds: string[]
    }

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
  refreshAnswer: (turnId: string) => void
  undo: (turnId: string) => void
  clear: () => void
  clearReceiptFlight: (turnId: string) => void
  appendReceipts: (itemIds: string[]) => void
  inputRef: RefObject<TextInputRef | null>
  focusInput: () => void
}

const PARSE_DEBOUNCE_MS = 80
const MAX_TURNS = 30
const MAX_QUERY_HISTORY = 5

const POCKET_LABELS: Record<PocketId, string> = {
  operating: 'Operativa',
  remunerated: 'Remunerado',
}

/**
 * Identity of a query for history dedupe. Built from the resolved fields in a
 * fixed order so equivalent specs that differ only in key order or period
 * label still collapse into one entry.
 */
function queryHistoryKey(query: QuerySpec): string {
  return JSON.stringify([
    query.kind,
    query.period?.id ?? null,
    query.period?.startISO ?? null,
    query.period?.endISO ?? null,
    query.period?.direction ?? null,
    query.movementKind ?? null,
    query.category ?? null,
    query.pocketId ?? null,
    query.horizonDays ?? null,
    query.grouping ?? null,
    query.scope ?? null,
    query.compare ?? null,
  ])
}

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

export function useChatSession(): ChatSession {
  const {
    state,
    todayISO,
    fullYearProjection,
    toggleOccurrencePaid,
    markReceivableCollected,
    payDebtInstallment,
    transferBetweenPockets,
    stateRevision,
  } = useFinancialStore()
  const { execute, undo: undoReceipt } = useChatActions()

  const [rawInput, setRawInput] = useState('')
  const [turns, setTurns] = useState<AssistantTurn[]>([])
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null)
  const [bankResult, setBankResult] = useState<EngineResult | null>(null)

  const inputRef = useRef<TextInputRef | null>(null)
  const turnCounter = useRef(0)
  const lastQueryRef = useRef<QuerySpec | null>(null)
  /** Recent query answers, most recent first; survives receipt-only turns. */
  const queryHistoryRef = useRef<QuerySpec[]>([])
  const turnsRef = useRef<AssistantTurn[]>([])
  const pendingRefreshRef = useRef<{ turnId: string; query: QuerySpec } | null>(null)
  const inputValueRef = useRef('')
  const interpretationRef = useRef<Interpretation | null>(null)
  const stateRevisionRef = useRef(stateRevision)
  const committedTextRef = useRef<string | null>(null)
  const input = rawInput
  const setInput = useCallback((nextText: string) => {
    committedTextRef.current = null
    setRawInput(nextText)
  }, [])
  turnsRef.current = turns
  inputValueRef.current = input
  interpretationRef.current = interpretation
  stateRevisionRef.current = stateRevision

  const interpretNow = useCallback(
    (text: string) =>
      interpretChatMessage(text, {
        state,
        todayISO,
        projection: fullYearProjection,
        lastQuery: lastQueryRef.current ?? undefined,
        queryHistory: queryHistoryRef.current.length > 0 ? queryHistoryRef.current : undefined,
      }),
    [fullYearProjection, state, todayISO],
  )

  useEffect(() => {
    if (input.trim() === '') {
      setInterpretation(null)
      setBankResult(null)
      return
    }

    const timer = setTimeout(() => {
      setInterpretation(interpretNow(input))
      setBankResult(
        looksLikeBankMessage(input)
          ? analyzeMessage(
              {
                id: 'assistant-bank',
                source: 'paste',
                body: input,
                receivedAtISO: `${todayISO}T12:00:00`,
              },
              { todayISO },
            )
          : null,
      )
    }, PARSE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [input, interpretNow, todayISO])

  const isChained = (interpretation?.steps?.length ?? 0) >= 2
  const batchCandidates: ChatCandidate[] = isChained
    ? (interpretation?.candidates ?? []).filter(
        (candidate) =>
          candidate.score >= EXECUTION_SCORE_THRESHOLD && candidate.missing.length === 0,
      )
    : []
  const hasBatch = batchCandidates.length >= 2
  const topCandidate: ChatCandidate | undefined = interpretation?.candidates[0]
  const alternatives = hasBatch ? [] : (interpretation?.candidates.slice(1) ?? [])
  const missing = topCandidate?.missing ?? []
  const canCommit =
    hasBatch ||
    Boolean(topCandidate && topCandidate.score >= EXECUTION_SCORE_THRESHOLD && missing.length === 0)
  const usefulParse = interpretation ? hasUsefulParse(interpretation.parsed, input) : false

  const appendPair = useCallback(
    (userText: string, toResultTurn: (id: string) => AssistantTurn) => {
      const userTurn: AssistantTurn = {
        id: `turn-${++turnCounter.current}`,
        kind: 'user',
        text: userText,
      }
      const resultTurn = toResultTurn(`turn-${++turnCounter.current}`)
      setTurns((prev) => [...prev, userTurn, resultTurn].slice(-MAX_TURNS))
    },
    [],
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
        ...(reference !== undefined ? { reference } : {}),
      }))
    },
    [appendPair, rememberQuery],
  )

  const appendReceipt = useCallback(
    (receipt: ChatReceipt, label: string, refreshTurnId?: string) => {
      const turn: AssistantTurn = {
        id: `turn-${++turnCounter.current}`,
        kind: 'receipt',
        receipt,
        label,
        undone: false,
        ...(refreshTurnId !== undefined ? { refreshTurnId } : {}),
      }
      setTurns((prev) => [...prev, turn].slice(-MAX_TURNS))
    },
    [],
  )

  const appendNote = useCallback(
    (note: { tone?: 'neutral' | 'warning' | 'error'; title: string; body: string }) => {
      const turn: AssistantTurn = {
        id: `turn-${++turnCounter.current}`,
        kind: 'note',
        title: note.title,
        body: note.body,
        ...(note.tone !== undefined ? { tone: note.tone } : {}),
      }
      setTurns((prev) => [...prev, turn].slice(-MAX_TURNS))
    },
    [],
  )

  const appendReceipts = useCallback((itemIds: string[]) => {
    if (itemIds.length === 0) return
    const turn: AssistantTurn = {
      id: `turn-${++turnCounter.current}`,
      kind: 'receipts',
      itemIds,
    }
    setTurns((prev) => [...prev, turn].slice(-MAX_TURNS))
  }, [])

  // A payment updates the store asynchronously. Recompute the frozen answer on
  // the next state pass so the card reflects the new paid/registered reality.
  useEffect(() => {
    const pending = pendingRefreshRef.current
    if (!pending) return
    pendingRefreshRef.current = null
    const answer = buildAnswer(pending.query, state, todayISO, fullYearProjection)
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id === pending.turnId && turn.kind === 'answer'
          ? { ...turn, answer, stateRevision }
          : turn,
      ),
    )
  }, [state, stateRevision, todayISO, fullYearProjection])

  const refreshAnswer = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'answer') return
      const answer = buildAnswer(turn.query, state, todayISO, fullYearProjection)
      setTurns((prev) =>
        prev.map((item) =>
          item.id === turnId && item.kind === 'answer' ? { ...item, answer, stateRevision } : item,
        ),
      )
    },
    [state, stateRevision, todayISO, fullYearProjection],
  )

  const focusInput = useCallback(() => {
    inputRef.current?.focus()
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
      const text = (options?.userText ?? input).trim()
      if (text !== '' && committedTextRef.current === text) return
      if (text !== '') committedTextRef.current = text

      const nextTurns: AssistantTurn[] = []
      if (text !== '') {
        nextTurns.push({
          id: `turn-${++turnCounter.current}`,
          kind: 'user',
          text,
        })
      }

      let anySucceeded = false
      for (const item of candidates) {
        const effective: ChatCandidate =
          options?.registerOnly && item.intent === 'create_movement'
            ? { ...item, registrationMode: 'register' }
            : item
        const result = execute(effective)
        if (result.ok && result.receipt) {
          anySucceeded = true
          nextTurns.push({
            id: `turn-${++turnCounter.current}`,
            kind: 'receipt',
            receipt: result.receipt,
            label: effective.label,
            undone: false,
            movement: movementCardModel(effective, todayISO),
          })
        } else {
          nextTurns.push({
            id: `turn-${++turnCounter.current}`,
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
          id: `turn-${++turnCounter.current}`,
          kind: 'answer',
          answer: options.answer,
          query: options.query,
          queryText: text,
          stateRevision: stateRevisionRef.current,
        })
      } else if (anySucceeded) {
        lastQueryRef.current = null
      }

      setTurns((prev) => [...prev, ...nextTurns].slice(-MAX_TURNS))
      if (anySucceeded) {
        setRawInput('')
        setInterpretation(null)
      }
      focusInput()
    },
    [execute, focusInput, input, rememberQuery, todayISO],
  )

  const commit = useCallback(
    (candidate?: ChatCandidate, enterFrom?: ChatCardFlight) => {
      const text = input.trim()
      if (text === '' && !candidate) return

      const current = candidate ? null : interpretNow(text)
      if (!candidate && (current?.steps?.length ?? 0) >= 2) {
        const executable = (current?.candidates ?? []).filter(
          (item) => item.score >= EXECUTION_SCORE_THRESHOLD && item.missing.length === 0,
        )
        if (executable.length >= 2) {
          commitBatch(executable, {
            userText: text,
            answer: current?.answer,
            query: current?.query,
          })
          return
        }
      }

      const parsed = current?.parsed ?? interpretation?.parsed
      const chosen = candidate ?? current?.candidates[0] ?? topCandidate

      if (!chosen) {
        if (current?.answer && current.query) {
          appendAnswerPair(text, current.answer, current.query, current.reference)
          setInput('')
          setInterpretation(null)
          focusInput()
          return
        }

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
        return
      }

      if (chosen.score < EXECUTION_SCORE_THRESHOLD || chosen.missing.length > 0) {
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
        return
      }

      if (text !== '' && committedTextRef.current === text) return
      committedTextRef.current = text

      const result = execute(chosen)
      const receipt = result.receipt

      if (result.ok && receipt) {
        lastQueryRef.current = null
        appendPair(text, (id) => ({
          id,
          kind: 'receipt',
          receipt,
          label: chosen.label,
          undone: false,
          movement: movementCardModel(chosen, todayISO),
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
      input,
      interpretation,
      interpretNow,
      setInput,
      todayISO,
      topCandidate,
    ],
  )

  const respond = useCallback(
    (patch?: Partial<QuerySpec>, sourceQuery?: QuerySpec) => {
      // A frozen card passes the query that produced it, so its chips patch
      // that query even after newer ones replaced lastQueryRef.
      const source = sourceQuery ?? lastQueryRef.current ?? interpretationRef.current?.query
      if (!source) return

      const query = patch ? { ...source, ...patch } : source
      const answer = buildAnswer(query, state, todayISO, fullYearProjection)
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
    [appendAnswerPair, focusInput, fullYearProjection, setInput, state, todayISO],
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
      if (turn?.kind !== 'receipt' || turn.undone || !turn.receipt.markPaid) return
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
      const debt = state.debts.find((item) => item.id === debtId)
      const debtName = debt?.name ?? 'Deuda'
      const installment = fullYearProjection.timelineEvents.find(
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
    [appendNote, appendReceipt, fullYearProjection, payDebtInstallment, state.debts],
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

      const from: PocketId = prefill.from ?? 'operating'
      const to: PocketId = from === 'operating' ? 'remunerated' : 'operating'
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
      const direction = `${POCKET_LABELS[from]} → ${POCKET_LABELS[to]}`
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

  const undo = useCallback(
    (turnId: string) => {
      const turn = turnsRef.current.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone) return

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

  const clear = useCallback(() => {
    setTurns([])
    setInput('')
    setInterpretation(null)
    setBankResult(null)
    lastQueryRef.current = null
    queryHistoryRef.current = []
    inputRef.current?.blur()
  }, [setInput])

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
    refreshAnswer,
    undo,
    clear,
    clearReceiptFlight,
    appendReceipts,
    inputRef,
    focusInput,
  }
}
