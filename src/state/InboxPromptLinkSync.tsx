import { MessageInbox } from 'app-messageinbox'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { RootStackParamList, StackNavigationProp } from '../navigation/types'

/**
 * Opens the inbox sheet when a confirmation prompt body launched the app
 * (cold start) or was tapped while the runtime is alive. Headless; mounted
 * inside the navigation container next to the other share bridges.
 */
export function InboxPromptLinkSync() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const inbox = useMemo(() => new MessageInbox(), [])
  const supported = useMemo(() => {
    try {
      return inbox.isSupported()
    } catch {
      return false
    }
  }, [inbox])

  const navigationRef = useRef(navigation)
  navigationRef.current = navigation
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const drain = useCallback(() => {
    if (!supported || !mountedRef.current) return
    try {
      if (!inbox.takeOpenInboxRequest()) return
      navigationRef.current.navigate('BandejaSheet')
    } catch {
      // A missing native build must never break the app.
    }
  }, [inbox, supported])

  useEffect(() => {
    if (!supported) return
    drain()
    try {
      inbox.setOnOpenInboxRequested(drain)
    } catch {
      return
    }
    return () => {
      try {
        inbox.clearOnOpenInboxRequested()
      } catch {
        // Same older build: nothing was registered.
      }
    }
  }, [drain, inbox, supported])

  return null
}
