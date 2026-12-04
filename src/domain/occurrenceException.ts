import type { FinancialState, OccurrenceException } from './types'

export type OccurrenceExceptionResult =
  | { ok: true; state: FinancialState }
  | { ok: false; error: string }

const paidError = 'Primero marca esta ocurrencia como pendiente para modificarla.'

export function updateOccurrenceException(
  state: FinancialState,
  key: string,
  exception?: OccurrenceException,
): OccurrenceExceptionResult {
  if (state.paidOccurrenceKeys[key] === true) return { ok: false, error: paidError }
  if (exception) {
    if (exception.key !== key || key !== `${exception.ruleId}:${exception.originalDateISO}`) {
      return { ok: false, error: 'La identidad de la ocurrencia no es válida.' }
    }
    return {
      ok: true,
      state: { ...state, exceptions: { ...state.exceptions, [key]: { ...exception } } },
    }
  }
  if (!Object.hasOwn(state.exceptions, key)) return { ok: true, state }
  const exceptions = { ...state.exceptions }
  delete exceptions[key]
  return { ok: true, state: { ...state, exceptions } }
}
