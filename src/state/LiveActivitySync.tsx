import { Reminders } from 'app-reminders'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildClosingLiveState, buildDueTodayLiveState } from '../domain/liveActivity'
import { afterFirstPaint } from './afterFirstPaint'
import {
  useClosingSummary,
  useCommitments,
  useFinancialState,
  useLiveActivitiesEnabled,
  useReminderPlan,
  useStateRevision,
  useTodayISO,
} from './financialSelectors'
import { useInbox } from './InboxStore'
import { useClosingLiveSession } from './liveSession'
import { useActiveProfileId } from './ProfileStore'
import { useReceipts } from './ReceiptStore'

/**
 * Publishes the opt-in live surface (due-today countdown while the day lasts,
 * closing progress while that sheet is open) to the native Reminders module.
 * Due-today wins the single slot. Publishing stops the moment the preference
 * is off or the state empties; the regular 9:00 reminder is untouched.
 */
export function LiveActivitySync() {
  const activeProfile = useActiveProfileId()
  const [reminders] = useState(() => new Reminders())
  const supported = useMemo(() => {
    try {
      return reminders.isSupported() && reminders.isLiveSupported()
    } catch {
      return false
    }
  }, [reminders])

  const enabled = useLiveActivitiesEnabled()
  const commitments = useCommitments()
  const todayISO = useTodayISO()
  const { hideAmounts, enabled: remindersEnabled } = useReminderPlan()
  const { pendingCount: inboxPending } = useInbox()
  const { openCount: receiptsOpen } = useReceipts()
  const closing = useClosingSummary()
  const closingSession = useClosingLiveSession()
  const state = useFinancialState()
  const stateRevision = useStateRevision()

  const payload = useMemo(() => {
    // Live surfaces are an extension of the reminder plan: no reminders,
    // no pinned surface (the pref itself stays untouched).
    if (!enabled || !remindersEnabled) return { json: '', key: '' }
    const dueToday = buildDueTodayLiveState({
      commitments,
      todayISO,
      hideAmounts,
    })
    const live =
      dueToday ??
      (closingSession.active
        ? buildClosingLiveState({
            todayISO,
            inboxPending,
            receiptsOpen,
            closingPending: closing.summary?.pendingCount ?? 0,
            totalAtMount: closingSession.totalAtMount,
          })
        : null)
    if (live === null) return { json: '', key: '' }
    return { json: JSON.stringify(live), key: JSON.stringify(live) }
  }, [
    commitments,
    closing.summary,
    closingSession.active,
    closingSession.totalAtMount,
    enabled,
    remindersEnabled,
    hideAmounts,
    inboxPending,
    receiptsOpen,
    todayISO,
  ])

  const publishedOnce = useRef(false)
  const lastPublishedKeyRef = useRef('')
  const initialized = state.initialized
  useEffect(() => {
    if (activeProfile !== 'personal') return
    if (!supported) return
    if (stateRevision < 0) return
    const publish = () => {
      const key = initialized ? payload.key : ''
      if (key === lastPublishedKeyRef.current) return
      try {
        if (key !== '') {
          reminders.publishLive(payload.json)
        } else if (lastPublishedKeyRef.current !== '') {
          reminders.clearLive()
        }
        lastPublishedKeyRef.current = key
      } catch {
        // A stale native build should never break the UI.
      }
    }
    if (publishedOnce.current) {
      publish()
      return
    }
    return afterFirstPaint(() => {
      publishedOnce.current = true
      publish()
    })
  }, [activeProfile, initialized, payload, reminders, stateRevision, supported])

  return null
}
