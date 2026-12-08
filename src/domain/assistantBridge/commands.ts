import type { MovementDraft } from '../chat/types'
import { daysInMonth } from '../format'
import { OPERATING_POCKET_ID } from '../pockets'
import type { Debt, MovementKind, PocketId } from '../types'
import {
  ASSISTANT_BRIDGE_SCHEMA_VERSION,
  type AssistantCommandSource,
  type AssistantCommandV1,
  type DebtPaymentMode,
  type RegisterDebtPaymentCommand,
  type RegisterMovementCommand,
} from './types'

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MAX_SAFE_COP = 900_000_000_000_000

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ISO_DATE_RE.exec(value)
  if (!match) return false
  const year = Number.parseInt(match[1]!, 10)
  const month = Number.parseInt(match[2]!, 10)
  const day = Number.parseInt(match[3]!, 10)
  if (month < 1 || month > 12) return false
  return day >= 1 && day <= daysInMonth(year, month)
}

function isValidPositiveAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_SAFE_COP
}

function isCommandSource(value: unknown): value is AssistantCommandSource {
  return value === 'android_appfunction' || value === 'ios_appintent'
}

function isMovementKind(value: unknown): value is MovementKind {
  return value === 'expense' || value === 'income'
}

/** Pocket ids are dynamic: any non-empty string is accepted and kept as received. */
function isPocketId(value: unknown): value is PocketId {
  return typeof value === 'string' && value.trim() !== ''
}

function isDebtPaymentMode(value: unknown): value is DebtPaymentMode {
  return value === 'installment' || value === 'extra'
}

function parseRegisterMovement(
  raw: Record<string, unknown>,
  fallbackTodayISO: string,
): RegisterMovementCommand | null {
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return null
  if (!isCommandSource(raw.source)) return null
  if (!isMovementKind(raw.kind)) return null
  if (!isValidPositiveAmount(raw.amount)) return null

  const title =
    typeof raw.title === 'string' && raw.title.trim() !== ''
      ? raw.title.trim().slice(0, 80)
      : raw.kind === 'expense'
        ? 'Gasto'
        : 'Ingreso'
  const category =
    typeof raw.category === 'string' && raw.category.trim() !== ''
      ? raw.category.trim().slice(0, 48)
      : raw.kind === 'income'
        ? 'Ingresos'
        : 'Otros'
  const pocketId: PocketId = isPocketId(raw.pocketId) ? raw.pocketId : OPERATING_POCKET_ID
  const dateISO = isValidISODate(raw.dateISO) ? raw.dateISO : fallbackTodayISO
  const createdAtISO =
    typeof raw.createdAtISO === 'string' && raw.createdAtISO.trim() !== ''
      ? raw.createdAtISO.trim()
      : `${dateISO}T00:00:00.000Z`

  return {
    version: ASSISTANT_BRIDGE_SCHEMA_VERSION,
    id: raw.id.trim(),
    type: 'register_movement',
    createdAtISO,
    source: raw.source,
    kind: raw.kind,
    amount: Math.round(raw.amount),
    title,
    category,
    pocketId,
    dateISO,
    affectBalance: typeof raw.affectBalance === 'boolean' ? raw.affectBalance : true,
  }
}

function parseRegisterDebtPayment(
  raw: Record<string, unknown>,
  fallbackTodayISO: string,
): RegisterDebtPaymentCommand | null {
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return null
  if (!isCommandSource(raw.source)) return null
  const mode: DebtPaymentMode = isDebtPaymentMode(raw.mode) ? raw.mode : 'installment'

  const debtId =
    typeof raw.debtId === 'string' && raw.debtId.trim() !== '' ? raw.debtId.trim() : undefined
  const debtName =
    typeof raw.debtName === 'string' && raw.debtName.trim() !== ''
      ? raw.debtName.trim().slice(0, 80)
      : undefined
  if (!debtId && !debtName) return null

  const amount = isValidPositiveAmount(raw.amount) ? Math.round(raw.amount) : undefined
  if (mode === 'extra' && amount === undefined) return null

  const dateISO = isValidISODate(raw.dateISO) ? raw.dateISO : fallbackTodayISO
  const createdAtISO =
    typeof raw.createdAtISO === 'string' && raw.createdAtISO.trim() !== ''
      ? raw.createdAtISO.trim()
      : `${dateISO}T00:00:00.000Z`

  return {
    version: ASSISTANT_BRIDGE_SCHEMA_VERSION,
    id: raw.id.trim(),
    type: 'register_debt_payment',
    createdAtISO,
    source: raw.source,
    ...(debtId !== undefined ? { debtId } : {}),
    ...(debtName !== undefined ? { debtName } : {}),
    mode,
    ...(amount !== undefined ? { amount } : {}),
    dateISO,
    deductFromOperating:
      typeof raw.deductFromOperating === 'boolean' ? raw.deductFromOperating : true,
  }
}

/**
 * Parses and validates the JSON array returned by the native pending queue.
 * Malformed or out-of-range commands are silently discarded so a bad payload
 * cannot block draining valid commands.
 */
export function parseAssistantCommandsJson(
  raw: string,
  fallbackTodayISO: string,
): AssistantCommandV1[] {
  if (raw.trim() === '') return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []

  const seenIds = new Set<string>()
  const commands: AssistantCommandV1[] = []
  for (const item of parsed) {
    if (!isPlainObject(item)) continue
    if (item.version !== ASSISTANT_BRIDGE_SCHEMA_VERSION) continue

    let command: AssistantCommandV1 | null = null
    if (item.type === 'register_movement') {
      command = parseRegisterMovement(item, fallbackTodayISO)
    } else if (item.type === 'register_debt_payment') {
      command = parseRegisterDebtPayment(item, fallbackTodayISO)
    }
    if (!command || seenIds.has(command.id)) continue
    seenIds.add(command.id)
    commands.push(command)
  }
  return commands
}

export function commandToRuleDraft(command: RegisterMovementCommand): MovementDraft {
  return {
    kind: command.kind,
    title: command.title,
    amount: command.amount,
    frequency: 'once',
    startDateISO: command.dateISO,
    category: command.category,
    pocketId: command.pocketId,
    provenance: {
      kind: 'explicit',
      title: 'explicit',
      amount: 'explicit',
      frequency: 'default',
      startDate: 'explicit',
      category: 'explicit',
      pocket: 'explicit',
    },
    ambiguousAmount: false,
  }
}

function normalizeLabel(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Resolves a debt payment command against active debts in the store.
 * Prefers exact `debtId`, then exact normalized name, then unambiguous substring.
 */
export function resolveDebtForCommand(
  debts: readonly Debt[],
  command: RegisterDebtPaymentCommand,
): Debt | undefined {
  const activeDebts = debts.filter((debt) => debt.balance > 0)
  if (command.debtId) {
    const byId = activeDebts.find((debt) => debt.id === command.debtId)
    if (byId) return byId
  }
  if (!command.debtName) return undefined

  const query = normalizeLabel(command.debtName)
  if (query === '') return undefined

  const exact = activeDebts.find((debt) => normalizeLabel(debt.name) === query)
  if (exact) return exact

  const partialMatches = activeDebts.filter((debt) => {
    const candidate = normalizeLabel(debt.name)
    return candidate.includes(query) || query.includes(candidate)
  })
  return partialMatches.length === 1 ? partialMatches[0] : undefined
}
