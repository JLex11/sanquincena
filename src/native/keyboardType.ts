import { TextInputKeyboard } from 'app-textinputkeyboard'
import type { View as NativeView } from 'nitro-ui-renderer/hybrids'

/** Software keyboard a field should open with. `'default'` is free text. */
export type FieldKeyboardType = 'default' | 'numeric' | 'decimal'

let keyboard: TextInputKeyboard | undefined

/**
 * Points a native text input at the right software keyboard. Best effort:
 * silently does nothing when the view is not mounted yet or the native
 * module is not registered (tests). Callers never need to guard.
 */
export function applyFieldKeyboardType(
  view: NativeView | null | undefined,
  type: FieldKeyboardType,
): void {
  if (!view) return
  try {
    keyboard ??= new TextInputKeyboard()
    keyboard.setKeyboardType(view, type)
  } catch {
    // The renderer defaults to a text keyboard; failing to specialize it
    // must never break the field.
  }
}
