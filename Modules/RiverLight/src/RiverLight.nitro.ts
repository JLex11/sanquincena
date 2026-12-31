import { Android, iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/RiverLight'

@iOS({ language: 'swift', implementation: { className: 'HybridRiverLight' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridRiverLight' } })
export declare class RiverLight extends HybridObject {
  public constructor()
  /** Empty, non-interactive viewport over the river and below the palms. */
  attach(target: View, stop: number, night: boolean): void
  detach(target: View): void
}
