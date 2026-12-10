import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ContactPicker'

/** One contact chosen in the system picker, with the phone number picked. */
export interface PickedContact {
  displayName: string
  phoneNumber: string
}

@iOS({ language: 'swift', implementation: { className: 'HybridContactPicker' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridContactPicker' } })
export declare class ContactPicker extends HybridObject {
  public constructor()

  /**
   * Presents the system contact picker. Resolves null when the user cancels.
   * No contacts permission is required: the system grants temporary access to
   * the row the user picks.
   */
  pickContact(): Promise<PickedContact | null>
}
