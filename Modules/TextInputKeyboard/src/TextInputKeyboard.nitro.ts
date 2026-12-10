import { Android, type HybridObject, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/TextInputKeyboard'

@iOS({ language: 'swift', implementation: { className: 'HybridTextInputKeyboard' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridTextInputKeyboard' } })
export declare class TextInputKeyboard extends HybridObject {
  public constructor()
  /**
   * Sets the software keyboard shown for a renderer TextInput view.
   * `type` is one of `'default'`, `'numeric'` or `'decimal'`.
   */
  setKeyboardType(view: View, type: string): void
}
