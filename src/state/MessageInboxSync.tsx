import { MessageInbox } from 'app-messageinbox'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { MessageEnvelope } from '../domain/inbox/types'
import { afterFirstPaint } from './afterFirstPaint'
import { useInbox } from './InboxStore'

function isMessageEnvelope(value: unknown): value is MessageEnvelope {
  if (typeof value !== 'object' || value === null) return false
  const envelope = value as Partial<MessageEnvelope>
  return (
    typeof envelope.id === 'string' &&
    (envelope.source === 'notification' || envelope.source === 'paste') &&
    typeof envelope.body === 'string' &&
    envelope.body.trim() !== '' &&
    typeof envelope.receivedAtISO === 'string'
  )
}

function parseEnvelopes(raw: string): MessageEnvelope[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isMessageEnvelope)
  } catch {
    return []
  }
}

/**
 * Bridges the native notification listener with the inbox store: pushes the
 * capture settings, drains the native queue on mount/resume, and ingests new
 * messages while the JS runtime is alive.
 */
export function MessageInboxSync() {
  const { settings, loaded, ingestEnvelopes } = useInbox()
  const inbox = useMemo(() => new MessageInbox(), [])
  const supported = useMemo(() => inbox.isSupported(), [inbox])

  const ingestRef = useRef(ingestEnvelopes)
  ingestRef.current = ingestEnvelopes
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded

  const drain = useCallback(() => {
    // A native callback can fire before the store finishes loading. Keep the
    // queue intact and let the loaded effect drain it once.
    if (!supported || !loadedRef.current) return
    try {
      if (!inbox.hasNotificationAccess() && !inbox.hasSmsPermission()) return
      const envelopes = parseEnvelopes(inbox.takeCapturedMessages())
      if (envelopes.length > 0) ingestRef.current(envelopes)
    } catch {
      // Keep the app alive; the native queue is retried on the next signal.
    }
  }, [inbox, supported])

  const allowedPackagesJson = JSON.stringify(settings.allowedPackages)

  useEffect(() => {
    if (!supported || !loaded) return
    inbox.setCaptureEnabled(settings.captureEnabled)
    inbox.setAllowedPackagesJson(allowedPackagesJson)
    inbox.setSmsCaptureEnabled(settings.smsCaptureEnabled)
  }, [
    allowedPackagesJson,
    inbox,
    loaded,
    settings.captureEnabled,
    settings.smsCaptureEnabled,
    supported,
  ])

  useEffect(() => {
    if (!supported) return
    inbox.setOnMessagesCaptured(drain)
    inbox.setOnAppResumed(drain)
    return () => {
      inbox.clearOnMessagesCaptured()
      inbox.clearOnAppResumed()
    }
  }, [drain, inbox, supported])

  const drainedOnceRef = useRef(false)
  useEffect(() => {
    if (!supported || !loaded) return
    if (drainedOnceRef.current) {
      drain()
      return
    }
    // Defer the startup drain until after the first paint; live callbacks
    // above still drain immediately when new messages arrive.
    return afterFirstPaint(() => {
      drainedOnceRef.current = true
      drain()
    })
  }, [drain, loaded, supported])

  return null
}
