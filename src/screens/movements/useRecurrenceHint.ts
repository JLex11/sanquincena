import { useCallback, useEffect, useState } from 'react'
import type { RecurrenceMatch } from '../../domain/recurrence/types'
import type { MovementFrequency, MovementKind, PocketId } from '../../domain/types'
import { useRecurrence } from '../../state/RecurrenceStore'

/** The form's TextField has no onBlur, so a pause is the only signal we get. */
const DEBOUNCE_MS = 500
/** Titles shorter than this are too generic to be worth a notice. */
const MIN_TITLE_LENGTH = 3

export interface UseRecurrenceHintOptions {
  /** False for edits and for drafts that already carry their own guidance. */
  enabled: boolean
  title: string
  kind: MovementKind
  amount: number
  category: string
  pocketId: PocketId
}

export interface RecurrenceHint {
  match: RecurrenceMatch | null
  /** Frequency the user accepted from history, so the form can label it. */
  detectedFrequency: MovementFrequency | null
  markUsed: (frequency: MovementFrequency) => void
  dismiss: () => void
  /** A manual frequency change hides the hint for the rest of this form. */
  markFrequencyChanged: () => void
}

/**
 * Debounced, one-shot recurrence notice for a brand-new movement. It only
 * reads patterns; applying them stays an explicit user action in the form.
 */
export function useRecurrenceHint({
  enabled,
  title,
  kind,
  amount,
  category,
  pocketId,
}: UseRecurrenceHintOptions): RecurrenceHint {
  const [match, setMatch] = useState<RecurrenceMatch | null>(null)
  const [hidden, setHidden] = useState(false)
  const [detectedFrequency, setDetectedFrequency] = useState<MovementFrequency | null>(null)

  const queryTitle = title.trim()
  const ready = enabled && !hidden && queryTitle.length >= MIN_TITLE_LENGTH
  const { matchDraft } = useRecurrence({ enabled: ready })

  useEffect(() => {
    if (!ready) {
      setMatch(null)
      return
    }

    // Clear any previous notice while the user is still typing; it only comes
    // back after the pause, so the row never trails the cursor.
    setMatch(null)

    const timer = setTimeout(() => {
      const [first] = matchDraft({
        title: queryTitle,
        kind,
        amount: amount > 0 ? amount : undefined,
        category: category.trim() === '' ? undefined : category.trim(),
        pocketId,
      })
      setMatch(first ?? null)
    }, DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [ready, queryTitle, kind, amount, category, pocketId, matchDraft])

  const markUsed = useCallback((frequency: MovementFrequency) => {
    setHidden(true)
    setMatch(null)
    setDetectedFrequency(frequency)
  }, [])

  const dismiss = useCallback(() => {
    setHidden(true)
    setMatch(null)
  }, [])

  const markFrequencyChanged = useCallback(() => {
    setHidden(true)
    setMatch(null)
    setDetectedFrequency(null)
  }, [])

  return { match, detectedFrequency, markUsed, dismiss, markFrequencyChanged }
}
