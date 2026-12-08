import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Haptics'

@iOS({ language: 'swift', implementation: { className: 'HybridHaptics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHaptics' } })
export declare class Haptics extends HybridObject {
  /** Whether the platform can play haptics at all. */
  static isSupported(): boolean

  /** Plays a physical impact. kind: light | medium | heavy | rigid | soft. */
  static impact(kind: string): void

  /** Plays a notification cue. kind: success | warning | error. */
  static notification(kind: string): void

  /** Plays a selection tick, for scrubbing and segment changes. */
  static selection(): void
}
