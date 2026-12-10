import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Reminders } from 'app-reminders'
import { useNavigation } from 'nitro-ui-navigation'
import { useCallback, useEffect, useState } from 'react'

type PermissionReader = {
  isSupported(): boolean
  hasPermission(): boolean
  requestPermission(): void
  openNotificationSettings(): void
}

type FocusNavigation = {
  addListener: (event: 'focus', listener: () => void) => () => void
}

function readPermission(reminders: PermissionReader): boolean {
  try {
    return reminders.isSupported() && reminders.hasPermission()
  } catch {
    return false
  }
}

// App-resume fan-out. Returning from the system notification settings does
// not re-fire the navigation focus event (the owner screen never stopped
// being the focused one), so the permission is also refreshed when the app
// returns to the foreground. This is the same QuickAddOverlay resume bridge
// App.tsx uses to reload the store on resume (MainActivity.onResume).
//
// The native bridge is registered exactly once per process and never
// cleared: the native clearOnMainAppResumed() drops *every* callback on the
// bridge, including App.tsx's reloadFromStorage, so a screen-level hook must
// not call it. Unsubscribing happens in this JS set instead.
const resumeListeners = new Set<() => void>()
let resumeBridgeRegistered = false

function ensureResumeBridgeRegistered() {
  if (resumeBridgeRegistered) return
  resumeBridgeRegistered = true
  try {
    new QuickAddOverlay().setOnMainAppResumed(() => {
      for (const listener of resumeListeners) listener()
    })
  } catch {
    // The native module may not be present in an old build; the focus
    // listener below still refreshes the permission on navigation.
    resumeBridgeRegistered = false
  }
}

/**
 * Reads the native notification permission and refreshes it when the owner
 * screen regains focus or when the app returns to the foreground (the user
 * may come back from system settings to the same screen). No polling: the
 * bridge is only crossed on mount, on focus and on resume.
 */
export function useReminderPermission() {
  const [reminders] = useState<PermissionReader>(() => new Reminders())
  const [permission, setPermission] = useState(() => readPermission(reminders))

  const refresh = useCallback(() => {
    setPermission(readPermission(reminders))
  }, [reminders])

  const navigation = useNavigation() as unknown as FocusNavigation

  useEffect(() => {
    refresh()
    resumeListeners.add(refresh)
    ensureResumeBridgeRegistered()
    const unsubscribeFocus = navigation.addListener('focus', refresh)
    return () => {
      unsubscribeFocus()
      resumeListeners.delete(refresh)
    }
  }, [navigation, refresh])

  const request = () => {
    try {
      reminders.requestPermission()
    } catch {
      // The native module may not be present in an old build.
    }
  }

  const openSettings = () => {
    try {
      reminders.openNotificationSettings()
    } catch {
      // The native module may not be present in an old build.
    }
  }

  return { permission, request, openSettings }
}
