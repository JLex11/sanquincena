/**
 * Nivel 2 personal alias memory: learns user-specific category and pocket
 * nicknames confirmed through Gemini and injects them into the lexical parser.
 *
 * Pure TS, zero React/storage/native/chatFallback imports (avoids cycles with
 * `src/domain/chat/parse.ts`).
 */

import { findCategories, findPockets } from '../chat/lexicon'
import { normalizeText } from '../chat/normalize'
import type { CategoryEntity, PocketEntity, TextSpan } from '../chat/types'
import type { FinancialState, Pocket, PocketId } from '../types'
import type { CloudActionPayload } from './contract'

export const PERSONAL_ALIASES_SCHEMA_VERSION = 1 as const
export const MAX_PERSONAL_ALIASES = 100

export interface PersonalAlias {
  id: string
  alias: string
  kind: 'category' | 'pocket' | 'entity'
  target: string
  hits: number
  createdAt: number
  lastUsedAt: number
}

const ALIAS_STOPWORDS = new Set([
  'gaste',
  'gasto',
  'gastos',
  'derroche',
  'mecatie',
  'solte',
  'pague',
  'pago',
  'pagos',
  'compre',
  'compra',
  'compras',
  'movimiento',
  'movimientos',
  'ingreso',
  'ingresos',
  'plata',
  'dinero',
  'lucas',
  'total',
  'saldo',
  'debito',
  'credito',
  'deuda',
  'deudas',
  'todo',
  'todos',
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'en',
  'por',
  'para',
  'con',
  'sin',
  'mi',
  'mis',
  'tu',
  'tus',
  'su',
  'sus',
  'que',
  'como',
  'cual',
  'cuanto',
  'hoy',
  'ayer',
  'antier',
  'anteayer',
  'manana',
  'mes',
  'semana',
])

const POCKET_PHRASE_RE =
  /(?:en|de|desde|con|a)\s+(?:la\s+|el\s+|mi\s+)?([a-z0-9][a-z0-9 ]{2,20})(?:\s+(?:hoy|ayer|antier|anteayer|este\s+mes|esta\s+semana)|$)/

const ENTITY_PHRASE_RE =
  /(?:me\s+debe|debe|preste\s+a|preste\s+al|prestamo\s+(?:a|al|de|del)|cobro\s+(?:a|al|de|del)|cobrar(?:le)?\s+(?:a|al)|deuda\s+(?:con|de|del)|le\s+debo\s+(?:a|al))\s+(?:el\s+|la\s+|al\s+|mi\s+)?([a-z0-9][a-z0-9 ]{2,20})(?:\s+(?:hoy|ayer|antier|anteayer|este\s+mes|esta\s+semana)|$)/

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function foldPhrase(raw: string): string {
  return normalizeText(raw).text.trim()
}

function isUsableAlias(alias: string, maxLength: number): boolean {
  if (alias.length < 3 || alias.length > maxLength) return false
  if (ALIAS_STOPWORDS.has(alias)) return false
  const words = alias.split(/\s+/)
  if (words.length < 1 || words.length > 2) return false
  if (words.every((word) => ALIAS_STOPWORDS.has(word))) return false
  return true
}

function resolveActivePocketId(name: string | undefined, state: FinancialState): PocketId | null {
  if (!name) return null
  const folded = foldPhrase(name)
  if (folded === '') return null
  const active = state.pockets.filter((pocket) => pocket.archived !== true)
  const exact = active.find(
    (pocket) => pocket.id === name.trim() || foldPhrase(pocket.name) === folded,
  )
  if (exact) return exact.id
  const bySub = active.find((pocket) => {
    const pName = foldPhrase(pocket.name)
    return pName.includes(folded) || folded.includes(pName)
  })
  return bySub?.id ?? null
}

/**
 * Extracts a personal category alias from a confirmed `create_movement` action
 * when the built-in lexicon does not already recognize the title.
 */
export function extractPersonalCategoryAlias(
  action: CloudActionPayload,
  now = Date.now(),
): PersonalAlias | null {
  if (action.intent !== 'create_movement' || !action.title || !action.category) return null
  const alias = foldPhrase(action.title)
  if (!isUsableAlias(alias, 24)) return null
  if (findCategories(alias).length > 0) return null
  return {
    id: `cat:${alias}`,
    alias,
    kind: 'category',
    target: action.category,
    hits: 1,
    createdAt: now,
    lastUsedAt: now,
  }
}

/**
 * Extracts a personal pocket nickname when Gemini mapped an unrecognized phrase
 * (e.g. "la negra") to one of the user's active pockets.
 */
export function extractPersonalPocketAlias(
  rawText: string,
  pocketName: string | undefined,
  state: FinancialState,
  now = Date.now(),
): PersonalAlias | null {
  const pocketId = resolveActivePocketId(pocketName, state)
  if (!pocketId) return null
  const normalized = foldPhrase(rawText)
  if (normalized === '') return null
  if (findPockets(normalized, state.pockets).length > 0) return null

  const match = POCKET_PHRASE_RE.exec(normalized)
  const candidate = match?.[1]?.trim().replace(/^(?:la|el|mi|mis)\s+/, '')
  if (!candidate || !isUsableAlias(candidate, 20)) return null
  if (findCategories(candidate).length > 0) return null
  return {
    id: `pocket:${candidate}`,
    alias: candidate,
    kind: 'pocket',
    target: pocketId,
    hits: 1,
    createdAt: now,
    lastUsedAt: now,
  }
}

/**
 * Extracts a personal entity nickname (e.g. "el mono" → "Juan Pablo") when
 * Gemini maps an unrecognized phrase to a real debtor/debt/merchant target.
 */
export function extractPersonalEntityAlias(
  rawText: string,
  resolvedTarget: string | undefined,
  now = Date.now(),
): PersonalAlias | null {
  const target = resolvedTarget?.trim()
  if (!target) return null
  const normalizedRaw = foldPhrase(rawText)
  const normalizedTarget = foldPhrase(target)
  if (!normalizedRaw || !normalizedTarget) return null
  if (normalizedRaw.includes(normalizedTarget)) return null
  const targetTokens = normalizedTarget.split(/\s+/).filter((token) => token.length >= 4)
  if (
    targetTokens.some((token) =>
      new RegExp(`(?<![a-z0-9])${escapeRegExp(token)}(?![a-z0-9])`).test(normalizedRaw),
    )
  ) {
    return null
  }

  const match = ENTITY_PHRASE_RE.exec(normalizedRaw)
  const candidate = match?.[1]?.trim().replace(/^(?:el|la|al|mi)\s+/, '')
  if (!candidate || candidate === normalizedTarget || !isUsableAlias(candidate, 20)) return null
  if (findCategories(candidate).length > 0) return null
  return {
    id: `entity:${candidate}`,
    alias: candidate,
    kind: 'entity',
    target,
    hits: 1,
    createdAt: now,
    lastUsedAt: now,
  }
}

export function resolvePersonalEntityAlias(
  search: string | undefined,
  aliases: readonly PersonalAlias[],
): string | undefined {
  if (!search) return undefined
  const folded = foldPhrase(search)
  if (!folded) return undefined
  const matched = aliases
    .filter((item) => item.kind === 'entity' && item.alias === folded)
    .sort((a, b) => b.hits - a.hits || b.lastUsedAt - a.lastUsedAt)[0]
  return matched?.target
}

function overlapsAny(span: TextSpan, existing: readonly TextSpan[]): boolean {
  return existing.some((item) => span.start < item.end && span.end > item.start)
}

export function matchPersonalCategoryAliases(
  normalizedText: string,
  aliases: readonly PersonalAlias[],
): CategoryEntity[] {
  const sorted = aliases
    .filter((item) => item.kind === 'category')
    .sort((a, b) => b.alias.length - a.alias.length || b.hits - a.hits)
  const matches: CategoryEntity[] = []
  for (const item of sorted) {
    const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(item.alias)}(?![a-z0-9])`, 'g')
    for (const match of normalizedText.matchAll(regex)) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (overlapsAny({ start, end }, matches)) continue
      matches.push({ start, end, category: item.target, alias: item.alias })
    }
  }
  return matches.sort((a, b) => a.start - b.start)
}

export function matchPersonalPocketAliases(
  normalizedText: string,
  aliases: readonly PersonalAlias[],
  pockets: readonly Pocket[] | undefined,
): PocketEntity[] {
  const activeIds =
    pockets !== undefined
      ? new Set(pockets.filter((pocket) => pocket.archived !== true).map((pocket) => pocket.id))
      : undefined
  const sorted = aliases
    .filter((item) => item.kind === 'pocket' && (!activeIds || activeIds.has(item.target)))
    .sort((a, b) => b.alias.length - a.alias.length || b.hits - a.hits)
  const matches: PocketEntity[] = []
  for (const item of sorted) {
    const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(item.alias)}(?![a-z0-9])`, 'g')
    for (const match of normalizedText.matchAll(regex)) {
      const start = match.index ?? 0
      const end = start + match[0].length
      if (overlapsAny({ start, end }, matches)) continue
      matches.push({ start, end, pocketId: item.target, raw: item.alias })
    }
  }
  return matches.sort((a, b) => a.start - b.start)
}

export function upsertPersonalAlias(
  aliases: readonly PersonalAlias[],
  next: PersonalAlias,
  max = MAX_PERSONAL_ALIASES,
): PersonalAlias[] {
  const existing = aliases.find((item) => item.id === next.id)
  const merged: PersonalAlias = existing
    ? {
        ...next,
        hits: existing.hits + 1,
        createdAt: existing.createdAt,
        lastUsedAt: Math.max(existing.lastUsedAt, next.lastUsedAt),
      }
    : next
  const rest = aliases.filter((item) => item.id !== next.id)
  return [merged, ...rest]
    .sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.hits - a.hits)
    .slice(0, max)
}

export function removePersonalAlias(
  aliases: readonly PersonalAlias[],
  id: string,
): PersonalAlias[] {
  return aliases.filter((item) => item.id !== id)
}
