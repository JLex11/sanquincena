import { MessageInbox } from 'app-messageinbox'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { MessageEnvelope } from '../domain/inbox/types'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'
import { useInbox } from './InboxStore'

interface SharedTextEntry {
  text: string
  sharedAtISO: string
}

function parseSharedTexts(raw: string): SharedTextEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (value): value is SharedTextEntry =>
        typeof value === 'object' &&
        value !== null &&
        typeof (value as SharedTextEntry).text === 'string' &&
        (value as SharedTextEntry).text.trim() !== '' &&
        typeof (value as SharedTextEntry).sharedAtISO === 'string',
    )
  } catch {
    return []
  }
}

/**
 * Drains plain text shared from other apps ( share sheet) into the inbox as
 * `paste` envelopes, reusing the bank-message parser and dedupe. Independent
 * of notification/SMS capture: sharing a text never requires those settings.
 */
export function TextShareSync() {
  const { loaded, ingestEnvelopes } = useInbox()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const inbox = useMemo(() => new MessageInbox(), [])
  const supported = useMemo(() => {
    try {
      return inbox.isSupported()
    } catch {
      return false
    }
  }, [inbox])

  const busyRef = useRef(false)
  const mountedRef = useRef(true)
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded
  const ingestRef = useRef(ingestEnvelopes)
  ingestRef.current = ingestEnvelopes
  const navigationRef = useRef(navigation)
  navigationRef.current = navigation

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const drain = useCallback(() => {
    if (!supported || !mountedRef.current || !loadedRef.current || busyRef.current) return
    busyRef.current = true
    try {
      const entries = parseSharedTexts(inbox.takeSharedTexts())
      if (entries.length === 0) return
      const envelopes: MessageEnvelope[] = entries.map((entry) => ({
        id: `share-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        source: 'paste',
        issuerHint: 'Compartido',
        body: entry.text.trim(),
        receivedAtISO: entry.sharedAtISO,
      }))
      const summary = ingestRef.current(envelopes)
      if (!mountedRef.current) return
      if (summary.added + summary.merged + summary.duplicates > 0) {
        navigationRef.current.navigate('BandejaSheet')
      } else if (summary.rejected > 0) {
        // Nothing is persisted for rejected texts: hand the first one to the
        // manual analyser instead of dropping it silently.
        const first = envelopes[0]
        if (first !== undefined) {
          navigationRef.current.navigate('AnalizarMensajeSheet', { prefill: first.body })
        }
      }
    } catch {
      // A missing native build must never break the app; the queue is retried
      // on the next signal.
    } finally {
      busyRef.current = false
    }
  }, [inbox, supported])

  useEffect(() => {
    if (!supported) return
    inbox.setOnSharedTextsAvailable(drain)
    return () => {
      inbox.clearOnSharedTextsAvailable()
    }
  }, [drain, inbox, supported])

  useEffect(() => {
    if (!supported || !loaded) return
    drain()
  }, [drain, loaded, supported])

  return null
}
