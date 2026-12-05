import type { TextInputRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Interpretation, interpretChatMessage } from '../../domain/chat/interpret'
import { buildAnswer } from '../../domain/chat/query/engine'
import type { ChatAnswer, QuerySpec } from '../../domain/chat/query/types'
import type { ChatCandidate, ChatSlot } from '../../domain/chat/types'
import { EXECUTION_SCORE_THRESHOLD } from '../../domain/chat/types'
import type { ChatReceipt } from '../../state/chatActions'
import { useChatActions } from '../../state/chatActions'
import { useFinancialStore } from '../../state/FinancialStore'
import {
  hasUsefulParse,
  missingSlotCopy,
  queryPatchLabel,
  unavailableIntentCopy,
} from './chatSessionCopy'

export { hasUsefulParse, missingSlotCopy } from './chatSessionCopy'

export type AssistantTurn =
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'receipt'; receipt: ChatReceipt; label: string; undone: boolean }
  | {
      id: string
      kind: 'answer'
      answer: ChatAnswer
      query: QuerySpec
      queryText: string
    }
  | {
      id: string
      kind: 'note'
      tone?: 'neutral' | 'warning' | 'error'
      title: string
      body: string
    }

export interface ChatSession {
  turns: AssistantTurn[]
  input: string
  setInput: (text: string) => void
  interpretation: Interpretation | null
  topCandidate: ChatCandidate | undefined
  alternatives: ChatCandidate[]
  canCommit: boolean
  missing: ChatSlot[]
  hasUsefulParse: boolean
  commit: (candidate?: ChatCandidate) => void
  respond: (patch?: Partial<QuerySpec>) => void
  undo: (turnId: string) => void
  clear: () => void
  inputRef: RefObject<TextInputRef | null>
  focusInput: () => void
}

const PARSE_DEBOUNCE_MS = 80
const MAX_TURNS = 30

export function useChatSession(): ChatSession {
  const { state, todayISO, fullYearProjection } = useFinancialStore()
  const { execute, undo: undoReceipt } = useChatActions()

  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<AssistantTurn[]>([])
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null)

  const inputRef = useRef<TextInputRef | null>(null)
  const turnCounter = useRef(0)
  const lastQueryRef = useRef<QuerySpec | null>(null)

  const interpretNow = useCallback(
    (text: string) =>
      interpretChatMessage(text, {
        state,
        todayISO,
        projection: fullYearProjection,
        lastQuery: lastQueryRef.current ?? undefined,
      }),
    [fullYearProjection, state, todayISO],
  )

  useEffect(() => {
    if (input.trim() === '') {
      setInterpretation(null)
      return
    }

    const timer = setTimeout(() => {
      setInterpretation(interpretNow(input))
    }, PARSE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [input, interpretNow])

  const topCandidate: ChatCandidate | undefined = interpretation?.candidates[0]
  const alternatives = interpretation?.candidates.slice(1) ?? []
  const missing = topCandidate?.missing ?? []
  const canCommit = Boolean(
    topCandidate && topCandidate.score >= EXECUTION_SCORE_THRESHOLD && missing.length === 0,
  )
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

  const appendAnswerPair = useCallback(
    (text: string, answer: ChatAnswer, query: QuerySpec) => {
      lastQueryRef.current = query
      appendPair(text, (id) => ({
        id,
        kind: 'answer',
        answer,
        query,
        queryText: text,
      }))
    },
    [appendPair],
  )

  const focusInput = useCallback(() => {
    inputRef.current?.focus()
  }, [])

  const commit = useCallback(
    (candidate?: ChatCandidate) => {
      const text = input.trim()
      if (text === '' && !candidate) return

      const current = candidate ? null : interpretNow(text)
      const parsed = current?.parsed ?? interpretation?.parsed
      const chosen = candidate ?? current?.candidates[0] ?? topCandidate

      if (!chosen) {
        if (current?.answer && current.query) {
          appendAnswerPair(text, current.answer, current.query)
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
        }))
        setInput('')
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
      setInput('')
    },
    [
      appendAnswerPair,
      appendPair,
      execute,
      focusInput,
      input,
      interpretation,
      interpretNow,
      topCandidate,
    ],
  )

  const respond = useCallback(
    (patch?: Partial<QuerySpec>) => {
      const source = lastQueryRef.current ?? interpretation?.query
      if (!source) return

      const query = patch ? { ...source, ...patch } : source
      const answer = buildAnswer(query, state, todayISO, fullYearProjection)
      const label = patch
        ? lastQueryRef.current
          ? queryPatchLabel(patch)
          : `${input.trim() || 'Consulta'} · ${queryPatchLabel(patch)}`
        : input.trim() || 'Consulta'

      appendAnswerPair(label, answer, query)
      setInput('')
      setInterpretation(null)
      focusInput()
    },
    [appendAnswerPair, focusInput, fullYearProjection, input, interpretation, state, todayISO],
  )

  const undo = useCallback(
    (turnId: string) => {
      const turn = turns.find((item) => item.id === turnId)
      if (turn?.kind !== 'receipt' || turn.undone) return

      undoReceipt(turn.receipt)
      setTurns((prev) =>
        prev.map((item) =>
          item.id === turnId && item.kind === 'receipt' ? { ...item, undone: true } : item,
        ),
      )
    },
    [turns, undoReceipt],
  )

  const clear = useCallback(() => {
    setTurns([])
    setInput('')
    setInterpretation(null)
    lastQueryRef.current = null
    inputRef.current?.blur()
  }, [])

  return {
    turns,
    input,
    setInput,
    interpretation,
    topCandidate,
    alternatives,
    canCommit,
    missing,
    hasUsefulParse: usefulParse,
    commit,
    respond,
    undo,
    clear,
    inputRef,
    focusInput,
  }
}
