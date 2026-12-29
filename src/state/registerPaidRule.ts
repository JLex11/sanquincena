import { accruePastPocketYield } from '../domain/advanceDate'
import { preparePaidRule } from '../domain/paidRule'
import type { FinancialState } from '../domain/types'
import { FinancialWriteConflict } from '../storage/financialSession'
import type { FinancialStoreActions } from './financialSelectors'

export function createRegisterPaidRule(
  current: () => FinancialState,
  commitAccrued: (next: FinancialState) => void,
  todayISO: string,
  nextId: () => string,
): FinancialStoreActions['registerPaidRule'] {
  return (input, affectBalance) => {
    try {
      const result = preparePaidRule(
        accruePastPocketYield(current(), todayISO),
        input,
        nextId(),
        affectBalance,
        todayISO,
      )
      if (!result.ok) return result
      commitAccrued(result.state)
      return { ok: true, rule: result.rule, occurrenceKey: result.occurrenceKey }
    } catch (error) {
      if (error instanceof FinancialWriteConflict || error instanceof RangeError)
        return { ok: false, error: error.message }
      return { ok: false, error: 'No se pudo guardar el movimiento.' }
    }
  }
}
