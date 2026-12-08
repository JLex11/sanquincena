import type { FinancialState, Pocket, PocketDeltas, PocketId } from './types'

export const OPERATING_POCKET_ID: PocketId = 'operating'
export const DEFAULT_REMUNERATED_POCKET_ID: PocketId = 'remunerated'
export const MAX_POCKET_NAME_LENGTH = 32

/** Default pockets for a brand-new document. Both start empty; the user may archive the second. */
export function createDefaultPockets(todayISO: string): Pocket[] {
  return [
    {
      id: OPERATING_POCKET_ID,
      name: 'Cuenta operativa',
      balance: 0,
      rateEA: 0,
      system: true,
      createdAtISO: todayISO,
    },
    {
      id: DEFAULT_REMUNERATED_POCKET_ID,
      name: 'Bolsillo remunerado',
      balance: 0,
      rateEA: 0,
      createdAtISO: todayISO,
    },
  ]
}

export function getPocket(state: FinancialState, id: PocketId): Pocket | undefined {
  return state.pockets.find((pocket) => pocket.id === id)
}

/** The protected operating pocket. Its invariant is enforced by backup validation. */
export function operatingPocket(state: FinancialState): Pocket {
  const pocket = getPocket(state, OPERATING_POCKET_ID)
  if (!pocket) {
    throw new RangeError('El estado no contiene la cuenta operativa.')
  }
  return pocket
}

/** Pockets shown in pickers and cards. Archived pockets stay in history only. */
export function activePockets(state: FinancialState): Pocket[] {
  return state.pockets.filter((pocket) => pocket.archived !== true)
}

export function pocketBalance(state: FinancialState, id: PocketId): number {
  return getPocket(state, id)?.balance ?? 0
}

export function operatingBalance(state: FinancialState): number {
  return pocketBalance(state, OPERATING_POCKET_ID)
}

export function pocketBalancesMap(state: FinancialState): Record<PocketId, number> {
  const balances: Record<PocketId, number> = {}
  for (const pocket of state.pockets) balances[pocket.id] = pocket.balance
  return balances
}

export function totalPocketBalance(state: FinancialState): number {
  let total = 0
  for (const pocket of state.pockets) {
    if (pocket.archived === true) continue
    total += pocket.balance
  }
  return total
}

export function pocketName(state: FinancialState, id: PocketId): string {
  return getPocket(state, id)?.name ?? 'Bolsillo'
}

export function isOperatingPocket(pocket: Pocket): boolean {
  return pocket.id === OPERATING_POCKET_ID
}

export function isYieldPocket(pocket: Pocket): boolean {
  return pocket.archived !== true && pocket.rateEA > 0
}

/** The pocket that backs the legacy "remunerated" summary: the first yield pocket. */
export function primaryYieldPocket(state: FinancialState): Pocket | undefined {
  const legacy = getPocket(state, DEFAULT_REMUNERATED_POCKET_ID)
  if (legacy && legacy.archived !== true && legacy.rateEA > 0) return legacy
  return activePockets(state).find((pocket) => pocket.rateEA > 0)
}

function normalizeAmount(value: number): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value * 1e6) / 1e6
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded
}

export function normalizePocketDeltas(deltas: PocketDeltas): PocketDeltas {
  const normalized: PocketDeltas = {}
  for (const [pocketId, value] of Object.entries(deltas)) {
    const amount = normalizeAmount(value)
    if (amount !== 0) normalized[pocketId] = amount
  }
  return normalized
}

export function sumPocketDeltas(deltas: PocketDeltas): number {
  let total = 0
  for (const value of Object.values(deltas)) total += value
  return normalizeAmount(total)
}

export function applyPocketDeltas(pockets: readonly Pocket[], deltas: PocketDeltas): Pocket[] {
  let changed = false
  const next = pockets.map((pocket) => {
    const delta = deltas[pocket.id]
    if (delta === undefined || delta === 0) return pocket
    changed = true
    return { ...pocket, balance: pocket.balance + delta }
  })
  return changed ? next : (pockets as Pocket[])
}

/** Deterministic id for user-created pockets: pk-1, pk-2, … */
export function nextPocketId(pockets: readonly Pocket[]): PocketId {
  let max = 0
  for (const pocket of pockets) {
    const match = /^pk-(\d+)$/.exec(pocket.id)
    if (!match) continue
    const value = Number(match[1])
    if (Number.isSafeInteger(value) && value > max) max = value
  }
  return `pk-${max + 1}`
}

/** Accent- and case-insensitive key so "Ahorro" and "ahorro" collide. */
export function normalizePocketName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function isPocketNameTaken(
  pockets: readonly Pocket[],
  name: string,
  exceptId?: PocketId,
): boolean {
  const key = normalizePocketName(name)
  return pockets.some(
    (pocket) => pocket.id !== exceptId && normalizePocketName(pocket.name) === key,
  )
}

/** Returns an error message, or null when the name is valid. Uniqueness is checked separately. */
export function validatePocketName(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed === '') return 'El nombre del bolsillo no puede estar vacío.'
  if (trimmed.length > MAX_POCKET_NAME_LENGTH) {
    return `El nombre no puede superar ${MAX_POCKET_NAME_LENGTH} caracteres.`
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: pocket names must reject control characters
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return 'El nombre contiene caracteres no permitidos.'
  }
  return null
}
