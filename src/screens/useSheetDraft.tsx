import type { StackNavigationOptions } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../components/ui/Button'
import { openSheetDraft } from '../state/sheetDrafts'
import { useTheme } from '../theme/tokens'

export function useSheetBack(
  navigation: { goBack: () => void; setOptions: (options: StackNavigationOptions) => void },
  back?: () => void,
  dismissAttempt?: () => void,
) {
  const close = useCallback(() => navigation.goBack(), [navigation])
  useLayoutEffect(() => {
    if (!back && !dismissAttempt) return
    navigation.setOptions({ onAndroidBackPress: back, onSheetDismissAttempt: dismissAttempt })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, back, dismissAttempt])
  return dismissAttempt ?? close
}

function DraftActions({ recover, discard }: { recover: () => void; discard: () => void }) {
  const { spacing } = useTheme()
  return (
    <View layout={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
      <Button title="Recuperar borrador" variant="tonal" onPress={recover} />
      <Button title="Descartar" variant="ghost" onPress={discard} />
    </View>
  )
}

export function useSheetDraft<T extends object>(
  key: string,
  values: T,
  restore: (saved: T) => void,
  edited?: boolean,
) {
  // Only a new editor identity starts a new baseline. Capture committed values
  // at unmount, including native drag/outside dismissals, without handling Back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: values are the initial fields for this key
  const draft = useMemo(() => openSheetDraft(key, values), [key])
  const latest = useRef({ values, edited })
  const [, refresh] = useState(0)
  useLayoutEffect(() => {
    latest.current = { values, edited }
  })
  useLayoutEffect(() => () => draft.leave(latest.current.values, latest.current.edited), [draft])
  const clearDraft = useCallback(() => {
    draft.clear(latest.current.values)
    refresh((n) => n + 1)
  }, [draft])
  const saved = draft.read()
  const recovery =
    saved && !(edited ?? draft.changed(values)) ? (
      <DraftActions
        recover={() => {
          clearDraft()
          restore(saved)
        }}
        discard={clearDraft}
      />
    ) : null
  const stashDraft = useCallback(() => {
    draft.leave(latest.current.values, latest.current.edited)
  }, [draft])
  return { recovery, clearDraft, stashDraft }
}
