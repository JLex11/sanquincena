import { MessageInbox, type MessagingApp } from 'app-messageinbox'
import { useNavigation } from 'nitro-ui-navigation'
import { useEffect, useState } from 'react'
import { useInbox } from './InboxStore'

type FocusNavigation = {
  addListener: (event: 'focus', listener: () => void) => () => void
}

export interface MessageInboxPermissions {
  supported: boolean
  messagingApps: readonly MessagingApp[]
  hasNotificationAccess: boolean
  hasSmsPermission: boolean
  pendingAccessRequest: boolean
  pendingSmsPermission: boolean
  openNotificationAccessSettings: () => void
  requestSmsPermission: () => void
  handleSmsCaptureToggle: (next: boolean) => void
}

/**
 * Native capture permissions for transaction detection, shared by the
 * Captura tab and the capture sheets. The system dialogs do not refire the
 * navigation focus event on return, so a granted permission is detected by
 * polling while a request is pending (the behavior the profile screen had
 * before this extraction; do not replace with focus-only refresh).
 */
export function useMessageInboxPermissions(): MessageInboxPermissions {
  const navigation = useNavigation() as unknown as FocusNavigation
  const { setSmsCaptureEnabled } = useInbox()
  const [messageInbox] = useState(() => new MessageInbox())
  const [supported] = useState(() => {
    try {
      return messageInbox.isSupported()
    } catch {
      return false
    }
  })
  const [messagingApps] = useState<readonly MessagingApp[]>(() => {
    if (!supported) return []
    try {
      return messageInbox.listMessagingApps()
    } catch {
      // A failing query must not take the settings surface down.
      return []
    }
  })
  const [hasNotificationAccess, setHasNotificationAccess] = useState(
    () => supported && messageInbox.hasNotificationAccess(),
  )
  const [pendingAccessRequest, setPendingAccessRequest] = useState(false)
  const [hasSmsPermission, setHasSmsPermission] = useState(
    () => supported && messageInbox.hasSmsPermission(),
  )
  const [pendingSmsPermission, setPendingSmsPermission] = useState(false)

  useEffect(() => {
    if (!supported) return
    const unsubscribe = navigation.addListener('focus', () => {
      setHasNotificationAccess(messageInbox.hasNotificationAccess())
      setHasSmsPermission(messageInbox.hasSmsPermission())
    })
    return unsubscribe
  }, [messageInbox, navigation, supported])

  useEffect(() => {
    if (!supported || !pendingAccessRequest) return
    const timer = setInterval(() => {
      if (!messageInbox.hasNotificationAccess()) return
      setHasNotificationAccess(true)
      setPendingAccessRequest(false)
    }, 500)
    return () => clearInterval(timer)
  }, [messageInbox, pendingAccessRequest, supported])

  useEffect(() => {
    if (!supported || !pendingSmsPermission) return
    const timer = setInterval(() => {
      if (!messageInbox.hasSmsPermission()) return
      setHasSmsPermission(true)
      setPendingSmsPermission(false)
      setSmsCaptureEnabled(true)
    }, 500)
    return () => clearInterval(timer)
  }, [messageInbox, pendingSmsPermission, setSmsCaptureEnabled, supported])

  const openNotificationAccessSettings = () => {
    setPendingAccessRequest(true)
    messageInbox.openNotificationAccessSettings()
  }

  const requestSmsPermission = () => {
    setPendingSmsPermission(true)
    messageInbox.requestSmsPermission()
  }

  const handleSmsCaptureToggle = (next: boolean) => {
    if (!next) {
      setPendingSmsPermission(false)
      setSmsCaptureEnabled(false)
      return
    }
    if (hasSmsPermission) {
      setSmsCaptureEnabled(true)
      return
    }
    setPendingSmsPermission(true)
    messageInbox.requestSmsPermission()
  }

  return {
    supported,
    messagingApps,
    hasNotificationAccess,
    hasSmsPermission,
    pendingAccessRequest,
    pendingSmsPermission,
    openNotificationAccessSettings,
    requestSmsPermission,
    handleSmsCaptureToggle,
  }
}
