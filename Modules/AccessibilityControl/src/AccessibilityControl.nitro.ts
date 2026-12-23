import { Android, type HybridObject, iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/AccessibilityControl'

@iOS({ language: 'swift', implementation: { className: 'HybridAccessibilityControl' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAccessibilityControl' } })
export declare class AccessibilityControl extends HybridObject {
  public constructor()
  configure(view: View, label: string, role: string, enabled: boolean, checked: boolean, identifier: string, onActivate: () => void): void
  clear(view: View): void
  getFontScale(): number
  isReduceMotionEnabled(): boolean
  announce(view: View, message: string): void
}
