import type { TextInputRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type Interpretation, interpretChatMessage } from '../../domain/chat/interpret'
import type { ChatCandidate, ChatSlot } from '../../domain/chat/types'
import { EXECUTION_SCORE_THRESHOLD } from '../../domain/chat/types'
import type { ChatReceipt } from '../../state/chatActions'
import { useChatActions } from '../../state/chatActions'
import { useFinancialStore } from '../../state/FinancialStore'
import { hasUsefulParse, missingSlotCopy, unavailableIntentCopy } from './chatSessionCopy'

export { hasUsefulParse, missingSlotCopy } from './chatSessionCopy'

export type AssistantTurn =
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'receipt'; receipt: ChatReceipt; label: string; undone: boolean }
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
  undo: (turnId: string) => void
  clear: () => void
  inputRef: RefObject<TextInputRef | null>
  focusInput: () => void
}

const PARSE_DEBOUNCE_MS = 80
const MAX_TURNS = 30

export function useChatSession(): ChatSession {
  const { state, todayISO } = useFinancialStore()
  const { execute, undo: undoReceipt } = useChatActions()

  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<AssistantTurn[]>([])
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null)

  const inputRef = useRef<TextInputRef | null>(null)
  const turnCounter = useRef(0)

  useEffect(() => {
    if (input.trim() === '') {
      setInterpretation(null)
      return
    }

    const timer = setTimeout(() => {
      setInterpretation(interpretChatMessage(input, { state, todayISO }))
    }, PARSE_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [input, state, todayISO])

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

  const focusInput = useCallback(() => {
    inputRef.current?.focus()
  }, [])

  const commit = useCallback(
    (candidate?: ChatCandidate) => {
      const chosen = candidate ?? topCandidate
      const text = input.trim()

      if (!chosen) {
        const copy = unavailableIntentCopy(interpretation?.parsed.intent)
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

      appendPair(text, (id) => ({
        id,
        kind: 'note',
        tone: 'error',
        title: 'No se pudo registrar',
        body: result.error ?? 'Inténtalo de nuevo.',
      }))
      setInput('')
    },
    [appendPair, execute, focusInput, input, interpretation, topCandidate],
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
    undo,
    clear,
    inputRef,
    focusInput,
  }
}
