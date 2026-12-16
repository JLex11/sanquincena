import type { FinancialState, Pocket, PocketDeltas, PocketId } from './types'

export const OPERATING_POCKET_ID: PocketId = 'operating'
export const DEFAULT_REMUNERATED_POCKET_ID: PocketId = 'remunerated'
export const MAX_POCKET_NAME_LENGTH = 32
export const MAX_POCKET_ACCOUNT_REF_LENGTH = 40

/** An overdraft counts toward the next contributions needed, never as negative savings. */
export function goalFunding(pocket: Pocket | undefined, target: number, wholePesos = false) {
  const balance = pocket && !pocket.archived ? pocket.balance : 0
  const current = wholePesos ? Math.floor(balance) : balance
  const saved = Math.max(0, current)
  return {
    balance,
    saved,
    remaining: Math.max(0, target - current),
    progress: target > 0 ? Math.min(1, saved / target) : 0,
  }
}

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

export function pocketImpact(pocket: Pick<Pocket, 'balance'>, signedAmount: number) {
  const before = pocket.balance
  const after = before + Math.round(signedAmount)
  return { before, after, overdrawn: after < 0 && after < before }
}

export function operatingBalance(state: FinancialState): number {
  return pocketBalance(state, OPERATING_POCKET_ID)
}

export function paymentPocket(
  state: FinancialState,
  amount: number,
  defaultId: string,
  selectedId?: string,
  frozenId?: string,
) {
  const options = activePockets(state)
  const id = frozenId ?? selectedId ?? defaultId
  const pocket = options.find((item) => item.id === id)
  return {
    options,
    pocket,
    impact: pocket && pocketImpact(pocket, -amount),
    canChoose: !frozenId && (options.length > 1 || !pocket),
    paymentPocketId: frozenId ? undefined : id,
  }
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

/**
 * Normalizes the identifier others use to send money to this pocket: trims
 * and removes all whitespace so the stored value copies cleanly into a bank
 * app (`0300 123 4567` and `03001234567` are the same account).
 */
export function normalizePocketAccountRef(value: string): string {
  return value.replace(/\s+/g, '').trim()
}

/**
 * Returns an error message, or null when the normalized account reference is
 * valid. Expects a non-empty normalized value; callers treat empty as "unset".
 * Accepts account/phone numbers and Bre-B keys (letters, digits and `@ . - _ +`).
 */
/** True when another pocket already references this QR file name. A stored file must belong to a single pocket, or removing it from one would strand the other. */
export function isPocketQrFileNameTaken(
  pockets: readonly Pocket[],
  fileName: string,
  exceptId?: PocketId,
): boolean {
  return pockets.some((pocket) => pocket.id !== exceptId && pocket.qrFileName === fileName)
}

export function validatePocketAccountRef(ref: string): string | null {
  if (ref.length < 4) {
    return 'El número de cuenta es muy corto; revisa que esté completo.'
  }
  if (ref.length > MAX_POCKET_ACCOUNT_REF_LENGTH) {
    return `El número de cuenta no puede superar ${MAX_POCKET_ACCOUNT_REF_LENGTH} caracteres.`
  }
  if (!/^[A-Za-z0-9@._+-]+$/.test(ref)) {
    return 'El número de cuenta contiene caracteres no permitidos.'
  }
  return null
}

/**
 * Validates a stored QR file name: a plain name inside the private pocket-QR
 * directory, never a path. Mirrors the native store's own validation.
 */
export function validatePocketQrFileName(fileName: string): string | null {
  if (
    fileName.trim() === '' ||
    fileName.length > 80 ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..') ||
    !/^[A-Za-z0-9._-]+$/.test(fileName)
  ) {
    return 'El nombre del archivo QR no es válido.'
  }
  return null
}

/** Last 4 digits of the pocket's account reference, for bank-message matching. */
export function pocketAccountLast4(pocket: Pocket): string | undefined {
  if (pocket.accountRef === undefined) return undefined
  const digits = pocket.accountRef.replace(/\D/g, '')
  return digits.length >= 4 ? digits.slice(-4) : undefined
}

/**
 * Masked account reference for cards, pickers and timelines: accounts and
 * phone numbers keep only their last 4 digits; Bre-B aliases with `@` keep
 * the domain so the key stays recognizable; other aliases keep first/last 2.
 */
export function maskedPocketAccountRef(pocket: Pocket): string | undefined {
  const ref = pocket.accountRef
  if (ref === undefined || ref === '') return undefined
  const at = ref.lastIndexOf('@')
  if (at > 0) {
    return `${ref.slice(0, 1)}•••@${ref.slice(at + 1)}`
  }
  if (/^[+\d.-]+$/.test(ref)) {
    const last4 = pocketAccountLast4(pocket)
    return last4 !== undefined ? `••••${last4}` : '••••'
  }
  return ref.length > 4 ? `${ref.slice(0, 2)}•••${ref.slice(-2)}` : '••••'
}

/** Pocket name plus its masked account reference, e.g. `Nequi ••••1234`. */
export function pocketDisplayLabel(pocket: Pocket): string {
  const masked = maskedPocketAccountRef(pocket)
  return masked !== undefined ? `${pocket.name} ${masked}` : pocket.name
}

/** Display label resolved by id; archived pockets keep resolving for history. */
export function pocketDisplayLabelById(state: FinancialState, id: PocketId): string {
  const pocket = getPocket(state, id)
  return pocket !== undefined ? pocketDisplayLabel(pocket) : pocketName(state, id)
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
