import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/FinancialWriteLock'

@iOS({ language: 'swift', implementation: { className: 'HybridFinancialWriteLock' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridFinancialWriteLock' } })
export declare class FinancialWriteLock extends HybridObject {
  public constructor()
  tryAcquire(): boolean
  release(): void
}
