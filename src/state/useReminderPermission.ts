import { Reminders } from 'app-reminders'
import { useEffect, useState } from 'react'

type PermissionReader = {
  isSupported(): boolean
  hasPermission(): boolean
  requestPermission(): void
  openNotificationSettings(): void
}

function readPermission(reminders: PermissionReader): boolean {
  try {
    return reminders.isSupported() && reminders.hasPermission()
  } catch {
    return false
  }
}

/**
 * Reads the native notification permission and refreshes it while the owner is
 * visible (the user may return from system settings).
 */
export function useReminderPermission() {
  const [reminders] = useState<PermissionReader>(() => new Reminders())
  const [permission, setPermission] = useState(() => readPermission(reminders))

  useEffect(() => {
    const refresh = () => setPermission(readPermission(reminders))
    refresh()
    const timer = setInterval(refresh, 1500)
    return () => clearInterval(timer)
  }, [reminders])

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
