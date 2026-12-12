import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/HomeWidget'

@iOS({ language: 'swift', implementation: { className: 'HybridHomeWidget' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHomeWidget' } })
export declare class HomeWidget extends HybridObject {
  public constructor()

  /** False when the platform cannot render home-screen widgets. */
  isSupported(): boolean

  /** Saves the display snapshot and refreshes every placed widget. */
  update(snapshotJson: string): void

  /** Removes the snapshot and renders the empty state. */
  clear(): void

  /** Saves the «Mi moto» display snapshot and refreshes every placed moto widget. */
  updateMoto(snapshotJson: string): void

  /** Removes the moto snapshot and renders its empty state. */
  clearMoto(): void
}