import {
  RECURRENCE_SCHEMA_VERSION,
  type RecurrenceDecision,
  type RecurrenceDecisionKind,
  type RecurrenceDocument,
} from '../domain/recurrence/types'
import type { SyncKeyValueStore } from './kv'

export const RECURRENCE_KEY = 'sanquincena:recurrence'

const DECISION_KINDS: ReadonlySet<string> = new Set<RecurrenceDecisionKind>([
  'snooze',
  'dismiss',
  'accept',
])
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function emptyRecurrenceDocument(): RecurrenceDocument {
  return {
    schemaVersion: RECURRENCE_SCHEMA_VERSION,
    decisions: {},
  }
}

function normalizeDecision(value: unknown): RecurrenceDecision | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  if (typeof raw.kind !== 'string' || !DECISION_KINDS.has(raw.kind)) return undefined
  if (typeof raw.atISO !== 'string' || !ISO_DATE_RE.test(raw.atISO)) return undefined
  const decision: RecurrenceDecision = {
    kind: raw.kind as RecurrenceDecisionKind,
    atISO: raw.atISO,
  }
  if (typeof raw.untilISO === 'string' && ISO_DATE_RE.test(raw.untilISO)) {
    decision.untilISO = raw.untilISO
  }
  if (typeof raw.ruleId === 'string' && raw.ruleId !== '') {
    decision.ruleId = raw.ruleId
  }
  return decision
}

export function loadRecurrenceDocument(store: SyncKeyValueStore): RecurrenceDocument {
  const raw = store.getString(RECURRENCE_KEY)
  if (raw === undefined) return emptyRecurrenceDocument()
  try {
    const parsed = JSON.parse(raw) as Partial<RecurrenceDocument>
    if (parsed.schemaVersion !== RECURRENCE_SCHEMA_VERSION) {
      return emptyRecurrenceDocument()
    }
    if (parsed.decisions === null || typeof parsed.decisions !== 'object') {
      return emptyRecurrenceDocument()
    }
    const decisions: Record<string, RecurrenceDecision> = {}
    for (const [key, value] of Object.entries(parsed.decisions)) {
      const decision = normalizeDecision(value)
      if (decision !== undefined) decisions[key] = decision
    }
    return { schemaVersion: RECURRENCE_SCHEMA_VERSION, decisions }
  } catch {
    return emptyRecurrenceDocument()
  }
}

export function saveRecurrenceDocument(store: SyncKeyValueStore, doc: RecurrenceDocument): void {
  const decisions: Record<string, RecurrenceDecision> = {}
  for (const [key, value] of Object.entries(doc.decisions)) {
    const decision = normalizeDecision(value)
    if (decision !== undefined) decisions[key] = decision
  }
  store.set(
    RECURRENCE_KEY,
    JSON.stringify({
      schemaVersion: RECURRENCE_SCHEMA_VERSION,
      decisions,
    }),
  )
}
