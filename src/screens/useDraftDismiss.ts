import type { StackNavigationOptions } from 'nitro-ui-navigation'
import { useCallback, useLayoutEffect } from 'react'
import { useDiscardGuard } from '../components/ui'

/** Keep native dismissal, Android back and the header in sync, including calendar subviews. */
export function useDraftDismiss(
  navigation: { goBack: () => void; setOptions: (options: StackNavigationOptions) => void },
  dirty: boolean,
  subviewBack?: () => void,
) {
  const leave = useCallback(() => navigation.goBack(), [navigation])
  const { close, prompt } = useDiscardGuard(dirty, leave)
  const intercept = subviewBack ?? (dirty ? close : undefined)
  useLayoutEffect(() => {
    navigation.setOptions({ onAndroidBackPress: intercept, onSheetDismissAttempt: intercept })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, intercept])
  return { close: subviewBack ?? close, prompt: subviewBack ? null : prompt }
}
