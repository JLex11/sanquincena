import { MessageInbox, type MessagingApp } from 'app-messageinbox'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useState } from 'react'
import { useInbox } from './InboxStore'

type FocusNavigation = {
  addListener: (event: 'focus', listener: () => void) => () => void
}

interface PromptCapability {
  canPrompt: boolean
  blocked: boolean
}

/** Reading the prompt permission must stay safe on builds/systems without it. */
function readPromptCapability(messageInbox: MessageInbox, supported: boolean): PromptCapability {
  if (!supported) return { canPrompt: false, blocked: false }
  try {
    return {
      canPrompt: messageInbox.canPostInboxPrompts(),
      blocked: messageInbox.areInboxPromptsBlocked(),
    }
  } catch {
    return { canPrompt: false, blocked: false }
  }
}

export interface MessageInboxPermissions {
  supported: boolean
  messagingApps: readonly MessagingApp[]
  hasNotificationAccess: boolean
  hasSmsPermission: boolean
  pendingAccessRequest: boolean
  pendingSmsPermission: boolean
  /** Android will show inbox prompts: notification permission and channel clear. */
  canPrompt: boolean
  /** Notifications or the prompts channel are blocked in system settings. */
  promptsBlocked: boolean
  openNotificationAccessSettings: () => void
  requestSmsPermission: () => void
  requestPromptPermission: () => void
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
  const [promptCapability, setPromptCapability] = useState<PromptCapability>(() =>
    readPromptCapability(messageInbox, supported),
  )
  const [pendingPromptPermission, setPendingPromptPermission] = useState(false)

  const refreshPromptCapability = useCallback(() => {
    setPromptCapability(readPromptCapability(messageInbox, supported))
  }, [messageInbox, supported])

  useEffect(() => {
    if (!supported) return
    const unsubscribe = navigation.addListener('focus', () => {
      setHasNotificationAccess(messageInbox.hasNotificationAccess())
      setHasSmsPermission(messageInbox.hasSmsPermission())
      refreshPromptCapability()
    })
    return unsubscribe
  }, [messageInbox, navigation, refreshPromptCapability, supported])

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

  // Android 13+ permission dialogs do not refire focus: poll while waiting,
  // and stop as soon as the answer is known (granted or blocked).
  useEffect(() => {
    if (!supported || !pendingPromptPermission) return
    const timer = setInterval(() => {
      const next = readPromptCapability(messageInbox, supported)
      setPromptCapability(next)
      if (next.canPrompt || next.blocked) setPendingPromptPermission(false)
    }, 500)
    return () => clearInterval(timer)
  }, [messageInbox, pendingPromptPermission, supported])

  const openNotificationAccessSettings = () => {
    setPendingAccessRequest(true)
    messageInbox.openNotificationAccessSettings()
  }

  const requestSmsPermission = () => {
    setPendingSmsPermission(true)
    messageInbox.requestSmsPermission()
  }

  const requestPromptPermission = () => {
    if (!supported) return
    try {
      messageInbox.requestInboxPromptPermission()
    } catch {
      // Older native builds without the prompt API: leave the switch usable.
      return
    }
    refreshPromptCapability()
    setPendingPromptPermission(true)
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
    canPrompt: promptCapability.canPrompt,
    promptsBlocked: promptCapability.blocked,
    openNotificationAccessSettings,
    requestSmsPermission,
    requestPromptPermission,
    handleSmsCaptureToggle,
  }
}
