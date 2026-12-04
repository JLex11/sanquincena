import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { AccessibilityControl } from 'app-accessibilitycontrol';
import type { View as NativeView } from 'nitro-ui-renderer/hybrids';

let control: AccessibilityControl | undefined;

export function useAccessibility(
  viewRef: RefObject<NativeView | null>,
  label: string | undefined,
  role: 'button' | 'switch' | 'text',
  enabled: boolean,
  checked: boolean,
  onActivate: () => void,
) {
  const actionRef = useRef(onActivate);
  actionRef.current = onActivate;
  const configuredRef = useRef(false);
  const mountedViewRef = useRef<NativeView | null>(null);

  useLayoutEffect(() => {
    const view = viewRef.current;
    mountedViewRef.current = view;
    if (!view) return;
    if (!label) {
      if (configuredRef.current && control) {
        control.clear(view);
        configuredRef.current = false;
      }
      return;
    }
    if (!control) control = new AccessibilityControl();
    control.configure(view, label, role, enabled, checked, () => actionRef.current());
    configuredRef.current = true;
  }, [viewRef, label, role, enabled, checked]);

  useEffect(() => {
    return () => {
      const view = mountedViewRef.current;
      if (configuredRef.current && view && control) {
        control.clear(view);
        configuredRef.current = false;
      }
    };
  }, []);
}
