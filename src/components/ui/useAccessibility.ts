import { AccessibilityControl } from 'app-accessibilitycontrol'
import type { View as NativeView } from 'nitro-ui-renderer/hybrids'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'

let control: AccessibilityControl | undefined

function isTestEnvironment(): boolean {
  return (
    (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === 'test'
  )
}

/** Emits a dev-only warning when an interactive control lacks an accessible name. */
export function warnMissingAccessibilityLabel(component: string, label: string | undefined) {
  if (!__DEV__ || isTestEnvironment() || label) return
  console.warn(`[a11y] ${component} no tiene label ni accessibilityLabel.`)
}

/** Best-effort announcement for important changes that happen away from focus. */
export function announceAccessibility(view: NativeView | null, message: string) {
  if (!view || !message) return
  try {
    if (!control) control = new AccessibilityControl()
    control.announce(view, message)
  } catch {
    // Older native builds and tests may not provide this optional capability.
  }
}

export function useAccessibility(
  viewRef: RefObject<NativeView | null>,
  label: string | undefined,
  role: 'button' | 'switch' | 'text',
  enabled: boolean,
  checked: boolean,
  onActivate: () => void,
  identifier?: string,
) {
  const actionRef = useRef(onActivate)
  actionRef.current = onActivate
  const [stableActivate] = useState(() => () => actionRef.current())
  const configuredRef = useRef(false)
  const mountedViewRef = useRef<NativeView | null>(null)

  useLayoutEffect(() => {
    const view = viewRef.current
    mountedViewRef.current = view
    if (!view) return
    if (!label) {
      if (configuredRef.current && control) {
        control.clear(view)
        configuredRef.current = false
      }
      return
    }
    if (!control) control = new AccessibilityControl()
    control.configure(view, label, role, enabled, checked, identifier ?? '', stableActivate)
    configuredRef.current = true
  }, [viewRef, label, role, enabled, checked, stableActivate, identifier])

  useEffect(() => {
    return () => {
      const view = mountedViewRef.current
      if (configuredRef.current && view && control) {
        control.clear(view)
        configuredRef.current = false
      }
    }
  }, [])
}
