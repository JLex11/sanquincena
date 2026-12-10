import { Platform } from 'nitro-ui-core'
import { Appearance, useColorScheme } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef } from 'react'
import { useFinancialPreferences } from '../state/financialSelectors'

export function ApplyTheme() {
  const preferences = useFinancialPreferences()
  const scheme = useColorScheme()
  const appliedMode = useRef(preferences.themeMode)

  // iOS applies the override from JavaScript, so it must run on every mount.
  useLayoutEffect(() => {
    if (Platform.OS !== 'ios') return
    Appearance.setColorScheme(preferences.themeMode)
  }, [preferences.themeMode])

  // Android applies the stored mode natively in MainActivity before the
  // Activity exists, so a cold start never recreates it. Only a mode the
  // native side did not see (a failed read or a user change) is applied here.
  useLayoutEffect(() => {
    if (Platform.OS !== 'android') return
    const mode = preferences.themeMode
    if (appliedMode.current === mode) {
      if (mode !== 'auto' && scheme !== mode) Appearance.setColorScheme(mode)
      return
    }
    appliedMode.current = mode
    Appearance.setColorScheme(mode)
  }, [preferences.themeMode, scheme])

  return null
}
