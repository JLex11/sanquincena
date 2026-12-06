import { useNavigation } from 'nitro-ui-navigation'
import { useEffect, useState } from 'react'

/**
 * Whether the screen that calls this hook is the active one.
 *
 * NitroUI tabs are lazy on first render but stay mounted afterwards, so a
 * hidden tab keeps consuming store updates. Consumer hooks that do real work
 * (recurrence detection) can use this flag to skip it until the user returns.
 * React Navigation emits `focus`/`blur` to the focused screen of a nested
 * navigator, which is why a tab switch updates this value.
 */
export function useScreenFocused(): boolean {
  const navigation = useNavigation()
  const [focused, setFocused] = useState(() => navigation.isFocused())

  useEffect(() => {
    const unsubscribeFocus = navigation.addListener('focus', () => setFocused(true))
    const unsubscribeBlur = navigation.addListener('blur', () => setFocused(false))
    setFocused(navigation.isFocused())
    return () => {
      unsubscribeFocus()
      unsubscribeBlur()
    }
  }, [navigation])

  return focused
}
