/**
 * Characterization harness: produces canonical, deterministic snapshots of the
 * public behaviour of the pure domain and storage layers.
 *
 * The exact same producer runs against two module sets:
 * - the immutable baseline snapshot (source of the goldens), and
 * - the repo under optimization (the actual result the tests compare).
 *
 * Goldens are ONLY generated from the baseline. See generate-goldens.ts.
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BASELINE_ROOT,
  bancolombiaSms,
  buildLedgerState,
  exceptionsState,
  inboxFixtures,
  receiptFixtures,
  sampleState,
  stressState,
  TODAY_ISO,
  textFixtures,
} from '../../benchmarks/fixtures'
import type { FinancialState } from '../../src/domain/types'

/**
 * Commit of the frozen v3 snapshot the goldens were generated from
 * (dynamic pockets). Recreate it with:
 *   mkdir -p /tmp/opencode/sanquincena-baseline
 *   git archive 79dac72 | tar -x -C /tmp/opencode/sanquincena-baseline
 * The older fe2e4c7 (v2) snapshot no longer reproduces the v3 goldens.
 */
export const BASELINE_COMMIT = '79dac72'

export function baselineSnapshotExists(): boolean {
  return existsSync(join(BASELINE_ROOT, 'src/domain/format.ts'))
}

export type PackageSource = 'baseline' | 'repository'

export interface FormatModule {
  addDaysISO(dateISO: string, days: number): string
  daysInTwelveMonthHorizon(dateISO: string): number
}

export interface ProjectionModule {
  projectCashFlow(
    state: FinancialState,
    options: { startDateISO: string; horizonDays: number },
  ): {
    error?: string
    points: unknown[]
    timelineEvents: unknown[]
    floorBreaches: unknown[]
    lowestPoint: unknown
    projectedEndTotal: number
    projectedTotalInterestEarned: number
  }
}

export interface LedgerModule {
  getLedger(state: FinancialState): unknown[]
  nextLedgerEntryId(entries: readonly unknown[]): string
  findOpenOccurrencePayment(state: FinancialState, key: string): { id: string } | undefined
  findOpenDebtPayment(
    state: FinancialState,
    debtId: string,
    sourceRecordId?: string,
  ): { id: string } | undefined
  ledgerEntriesInRange(state: FinancialState, startISO: string, endISO: string): { id: string }[]
  findOpenReceivableCollection(state: FinancialState, id: string): { id: string } | undefined
  summarizeLedger(state: FinancialState, startISO: string, endISO: string): unknown
  ledgerBalanceDeltas(state: FinancialState): { operating: number; remunerated: number }
}

export interface ParseModule {
  parseChatMessage(input: string, options: { todayISO: string }): unknown
}

export interface InterpretModule {
  interpretChatMessage(
    input: string,
    options: Record<string, unknown>,
  ): { parsed: unknown; candidates: unknown[]; query?: unknown; answer?: unknown }
}

export interface InboxModule {
  analyzeMessage(envelope: unknown, options?: { todayISO?: string }): unknown
}

export interface ReceiptModule {
  analyzeReceipt(input: unknown): unknown
}

export interface RecurrenceModule {
  detectRecurrencePatterns(state: FinancialState, todayISO: string): unknown[]
}

export interface SyncKeyValueStore {
  getString(key: string): string | undefined
  set(key: string, value: string): void
  remove(key: string): void
  clearAll(): void
}

export interface KvModule {
  createMemoryStore(initial?: Record<string, string>): SyncKeyValueStore
}

export interface StorageModule {
  FINANCIAL_STATE_KEY: string
  PREFERENCES_KEY: string
  PROFILE_NAME_KEY: string
  RECOVERY_STATE_KEY: string
  DEFAULT_PREFERENCES: unknown
  loadFinancialState(store: SyncKeyValueStore, fallbackTodayISO?: string): FinancialState
  saveFinancialState(store: SyncKeyValueStore, state: FinancialState): void
  loadPreferences(store: SyncKeyValueStore): unknown
  savePreferences(store: SyncKeyValueStore, prefs: unknown): void
  loadProfileName(store: SyncKeyValueStore): string
  saveProfileName(store: SyncKeyValueStore, name: string): string
  resetRepository(store: SyncKeyValueStore, todayISO?: string): FinancialState
}

export interface BackupModule {
  createSampleFinancialState(todayISO: string): FinancialState
  importBackupJson(rawJson: string): unknown
}

export interface DomainModules {
  source: PackageSource
  root: string
  format: FormatModule
  projection: ProjectionModule
  ledger: LedgerModule
  parse: ParseModule
  interpret: InterpretModule
  inbox: InboxModule
  receipt: ReceiptModule
  recurrence: RecurrenceModule
  kv: KvModule
  storage: StorageModule
  backup: BackupModule
}

async function loadFrom<T>(root: string, relativePath: string): Promise<T> {
  return (await import(`${root}/${relativePath}`)) as T
}

export async function loadRepositoryModules(): Promise<DomainModules> {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
  const load = <T>(path: string) => loadFrom<T>(repoRoot, path)
  const [
    format,
    projection,
    ledger,
    parse,
    interpret,
    inbox,
    receipt,
    recurrence,
    kv,
    storage,
    backup,
  ] = await Promise.all([
    load<FormatModule>('src/domain/format'),
    load<ProjectionModule>('src/domain/projection'),
    load<LedgerModule>('src/domain/ledger'),
    load<ParseModule>('src/domain/chat/parse'),
    load<InterpretModule>('src/domain/chat/interpret'),
    load<InboxModule>('src/domain/inbox/pipeline'),
    load<ReceiptModule>('src/domain/receipt/pipeline'),
    load<RecurrenceModule>('src/domain/recurrence/detect'),
    load<KvModule>('src/storage/kv'),
    load<StorageModule>('src/storage/repository'),
    load<BackupModule>('src/domain/backup'),
  ])
  return {
    source: 'repository',
    root: repoRoot,
    format,
    projection,
    ledger,
    parse,
    interpret,
    inbox,
    receipt,
    recurrence,
    kv,
    storage,
    backup,
  }
}

export async function loadBaselineModules(): Promise<DomainModules> {
  const load = <T>(path: string) => loadFrom<T>(BASELINE_ROOT, path)
  const [
    format,
    projection,
    ledger,
    parse,
    interpret,
    inbox,
    receipt,
    recurrence,
    kv,
    storage,
    backup,
  ] = await Promise.all([
    load<FormatModule>('src/domain/format.ts'),
    load<ProjectionModule>('src/domain/projection.ts'),
    load<LedgerModule>('src/domain/ledger.ts'),
    load<ParseModule>('src/domain/chat/parse.ts'),
    load<InterpretModule>('src/domain/chat/interpret.ts'),
    load<InboxModule>('src/domain/inbox/pipeline.ts'),
    load<ReceiptModule>('src/domain/receipt/pipeline.ts'),
    load<RecurrenceModule>('src/domain/recurrence/detect.ts'),
    load<KvModule>('src/storage/kv.ts'),
    load<StorageModule>('src/storage/repository.ts'),
    load<BackupModule>('src/domain/backup.ts'),
  ])
  return {
    source: 'baseline',
    root: BASELINE_ROOT,
    format,
    projection,
    ledger,
    parse,
    interpret,
    inbox,
    receipt,
    recurrence,
    kv,
    storage,
    backup,
  }
}

/** JSON canonical form: drops undefined, so goldens round-trip exactly. */
export function canonical<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

interface Point {
  dateISO: string
  operatingBalance: number
  remuneratedBalance: number
  total: number
  belowFloor: boolean
}

interface TimelineEvent {
  key: string
  dateISO: string
  scheduledDateISO: string
  originalDateISO: string
  source: string
  kind: string
  title: string
  category: string
  amount: number
  pocketId: string
  toPocketId?: string
  paid: boolean
  skipped: boolean
  isException: boolean
  balanceAfter: number
  ruleId?: string
  debtId?: string
  receivableId?: string
  transferId?: string
  interestAmount?: number
  principalAmount?: number
  historicalAmountUnknown?: boolean
  historicalDetailsUnknown?: boolean
}

function serializeEvent(event: TimelineEvent): Record<string, unknown> {
  const out: Record<string, unknown> = {
    key: event.key,
    dateISO: event.dateISO,
    scheduledDateISO: event.scheduledDateISO,
    originalDateISO: event.originalDateISO,
    source: event.source,
    kind: event.kind,
    title: event.title,
    category: event.category,
    amount: event.amount,
    balanceAfter: event.balanceAfter,
    paid: event.paid,
    skipped: event.skipped,
    isException: event.isException,
  }
  if (event.pocketId !== undefined) out.pocketId = event.pocketId
  if (event.toPocketId !== undefined) out.toPocketId = event.toPocketId
  if (event.ruleId !== undefined) out.ruleId = event.ruleId
  if (event.debtId !== undefined) out.debtId = event.debtId
  if (event.receivableId !== undefined) out.receivableId = event.receivableId
  if (event.transferId !== undefined) out.transferId = event.transferId
  if (event.interestAmount !== undefined) out.interestAmount = event.interestAmount
  if (event.principalAmount !== undefined) out.principalAmount = event.principalAmount
  if (event.historicalAmountUnknown) out.historicalAmountUnknown = true
  if (event.historicalDetailsUnknown) out.historicalDetailsUnknown = true
  return out
}

function projectionCase(
  projection: ProjectionModule,
  state: FinancialState,
  horizonDays: number,
): Record<string, unknown> {
  const result = projection.projectCashFlow(state, { startDateISO: TODAY_ISO, horizonDays })
  const points = result.points as Point[]
  return {
    error: result.error ?? null,
    points: points.map((point) => ({
      dateISO: point.dateISO,
      operatingBalance: point.operatingBalance,
      remuneratedBalance: point.remuneratedBalance,
      total: point.total,
      belowFloor: point.belowFloor,
    })),
    timelineEvents: (result.timelineEvents as TimelineEvent[]).map(serializeEvent),
    floorBreaches: result.floorBreaches,
    lowestPoint: result.lowestPoint,
    projectedEndTotal: result.projectedEndTotal,
    projectedTotalInterestEarned: result.projectedTotalInterestEarned,
  }
}

export type ProjectionCaseKey =
  | 'sample90'
  | 'sample365'
  | 'stress90'
  | 'stress365'
  | 'exceptions365'

interface ProjectionGoldenCase {
  key: ProjectionCaseKey
  horizon: number
  fixture: 'sample' | 'stress' | 'exceptions'
}

export const PROJECTION_GOLDEN_CASES: readonly ProjectionGoldenCase[] = [
  { key: 'sample90', horizon: 90, fixture: 'sample' },
  { key: 'sample365', horizon: 365, fixture: 'sample' },
  { key: 'stress90', horizon: 90, fixture: 'stress' },
  { key: 'stress365', horizon: 365, fixture: 'stress' },
  { key: 'exceptions365', horizon: 365, fixture: 'exceptions' },
]

/** Events per golden chunk: keeps each file below Biome's 1 MiB limit. */
const PROJECTION_EVENTS_PER_CHUNK = 500

export interface GoldenChunk {
  file: string
  payload: Record<string, unknown>
}

/**
 * Splits one projection case into a summary file plus fixed-size event chunks.
 * The chunk count lives in the summary so a missing or extra chunk fails loudly.
 */
export function splitProjectionCase(casePayload: Record<string, unknown>): GoldenChunk[] {
  const key = String(casePayload.case)
  const result = casePayload.result as Record<string, unknown>
  const events = (result.timelineEvents ?? []) as unknown[]
  const { timelineEvents: _timelineEvents, ...rest } = result
  const chunkCount = Math.max(1, Math.ceil(events.length / PROJECTION_EVENTS_PER_CHUNK))
  const chunks: GoldenChunk[] = [
    {
      file: `projection-${key}-summary.json`,
      payload: { ...casePayload, result: { ...rest, eventChunks: chunkCount } },
    },
  ]
  for (let index = 0; index < chunkCount; index += 1) {
    chunks.push({
      file: `projection-${key}-events-${index + 1}.json`,
      payload: {
        todayISO: casePayload.todayISO,
        case: key,
        chunk: index + 1,
        chunkCount,
        events: events.slice(
          index * PROJECTION_EVENTS_PER_CHUNK,
          (index + 1) * PROJECTION_EVENTS_PER_CHUNK,
        ),
      },
    })
  }
  return chunks
}

/**
 * One case per file: keeps every golden below Biome's 1 MiB processing limit so
 * `biome check .` stays clean without ignoring the directory.
 */
export function produceProjectionCase(
  modules: DomainModules,
  key: ProjectionCaseKey,
): Record<string, unknown> {
  const config = PROJECTION_GOLDEN_CASES.find((item) => item.key === key)
  if (config === undefined) throw new Error(`Unknown projection case: ${key}`)
  const state =
    config.fixture === 'sample'
      ? sampleState
      : config.fixture === 'stress'
        ? stressState
        : exceptionsState
  return {
    todayISO: TODAY_ISO,
    case: key,
    result: projectionCase(modules.projection, state, config.horizon),
  }
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

function firstAndLastIds(ids: readonly string[]): { count: number; first: string; last: string } {
  return { count: ids.length, first: ids[0] ?? '', last: ids[ids.length - 1] ?? '' }
}

export function produceLedgerGoldens(modules: DomainModules): Record<string, unknown> {
  const ledger = modules.ledger
  // History reads effective dates: the 12-month window is the past year, not
  // the future projection horizon.
  const endISO = TODAY_ISO
  const start12mISO = modules.format.addDaysISO(TODAY_ISO, -364)
  const startWeekISO = modules.format.addDaysISO(TODAY_ISO, -6)
  const entries = ledger.getLedger(stressState) as { id: string }[]
  const range12m = ledger.ledgerEntriesInRange(stressState, start12mISO, endISO)
  const rangeWeek = ledger.ledgerEntriesInRange(stressState, startWeekISO, endISO)

  const openOccurrences: Record<string, string | null> = {}
  for (const key of Object.keys(stressState.paidOccurrenceKeys).sort()) {
    openOccurrences[key] = ledger.findOpenOccurrencePayment(stressState, key)?.id ?? null
  }
  const openDebts: Record<string, string | null> = {}
  for (const debt of stressState.debts) {
    openDebts[debt.id] = ledger.findOpenDebtPayment(stressState, debt.id)?.id ?? null
  }
  const openCollections: Record<string, string | null> = {}
  for (const receivable of stressState.receivables) {
    openCollections[receivable.id] =
      ledger.findOpenReceivableCollection(stressState, receivable.id)?.id ?? null
  }

  return {
    todayISO: TODAY_ISO,
    entryCount: entries.length,
    nextId: ledger.nextLedgerEntryId(entries),
    summary12m: ledger.summarizeLedger(stressState, start12mISO, endISO),
    summaryWeek: ledger.summarizeLedger(stressState, startWeekISO, endISO),
    range12m: firstAndLastIds(range12m.map((entry) => entry.id)),
    rangeWeek: firstAndLastIds(rangeWeek.map((entry) => entry.id)),
    rangeWeekIds: rangeWeek.map((entry) => entry.id),
    openOccurrences,
    openDebts,
    openCollections,
    balanceDeltas: ledger.ledgerBalanceDeltas(stressState),
  }
}

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

interface ChatTurn {
  id: string
  input: string
  followUpFrom?: string
  historyFrom?: readonly string[]
}

const CHAT_CORPUS: readonly ChatTurn[] = [
  { id: 'registro-simple', input: 'gasté 45.000 en mercado ayer' },
  { id: 'registro-futuro', input: 'anota arriendo 1.550.000 el 5 de enero' },
  { id: 'registro-ingreso', input: 'recibí 2.300.000 de salario' },
  { id: 'consulta-gasto-mes', input: '¿cuánto gasté este mes?' },
  { id: 'seguimiento-mes-pasado', input: 'y el mes pasado', followUpFrom: 'consulta-gasto-mes' },
  { id: 'referencia-la-anterior', input: 'la anterior', historyFrom: ['consulta-gasto-mes'] },
  {
    id: 'referencia-comparar',
    input: 'compáralo con la anterior',
    historyFrom: ['consulta-gasto-mes', 'seguimiento-mes-pasado'],
  },
  { id: 'consulta-deudas', input: '¿cuánto debo en total?' },
  { id: 'consulta-proyeccion', input: '¿cómo voy a terminar el año?' },
  { id: 'consulta-rendimientos', input: '¿cuánto rendí este mes?' },
  { id: 'typo', input: 'gaste 50 mil en comdia' },
  { id: 'acentos', input: 'transferí 500 mil al bolsillo remunerado' },
  { id: 'mensaje-bancario', input: bancolombiaSms },
  { id: 'vacio', input: '' },
  { id: 'texto-10k', input: textFixtures.chatText10k },
]

function summarizeAnswer(answer: unknown): unknown {
  if (answer === null || typeof answer !== 'object') return answer ?? null
  const copy = { ...(answer as Record<string, unknown>) }
  const points = copy.points
  if (Array.isArray(points)) {
    copy.points = { count: points.length, first: points[0] ?? null, last: points.at(-1) ?? null }
  }
  return copy
}

export function produceChatGoldens(modules: DomainModules): Record<string, unknown> {
  const turns: Record<string, unknown> = {}
  const byId = new Map<string, { query?: unknown }>()
  for (const turn of CHAT_CORPUS) {
    const options: Record<string, unknown> = { todayISO: TODAY_ISO, state: sampleState }
    if (turn.followUpFrom !== undefined) {
      const previous = byId.get(turn.followUpFrom)
      if (previous?.query !== undefined) options.lastQuery = previous.query
    }
    if (turn.historyFrom !== undefined) {
      options.queryHistory = turn.historyFrom
        .map((id) => byId.get(id)?.query)
        .filter((query): query is unknown => query !== undefined)
    }
    const parsed = modules.parse.parseChatMessage(turn.input, { todayISO: TODAY_ISO })
    const interpretation = modules.interpret.interpretChatMessage(turn.input, options)
    byId.set(turn.id, interpretation)
    turns[turn.id] = {
      inputBytes: new TextEncoder().encode(turn.input).length,
      parse: parsed,
      interpret: {
        parsed: interpretation.parsed,
        candidates: interpretation.candidates,
        query: interpretation.query ?? null,
        answer: summarizeAnswer(interpretation.answer),
      },
    }
  }
  return { todayISO: TODAY_ISO, turns }
}

// ---------------------------------------------------------------------------
// Inbox and receipts
// ---------------------------------------------------------------------------

export function produceInboxGoldens(modules: DomainModules): Record<string, unknown> {
  const receivedAtISO = '2026-12-05T12:00:00-05:00'
  const messages: Record<string, string> = {
    purchase: inboxFixtures.purchase,
    transfer: inboxFixtures.transfer,
    cardPayment: inboxFixtures.cardPayment,
    rejectedOtp: inboxFixtures.rejectedOtp,
    usAmount: inboxFixtures.usAmount,
    empty: '',
  }
  const results: Record<string, unknown> = {}
  for (const [id, body] of Object.entries(messages)) {
    results[id] = modules.inbox.analyzeMessage(
      {
        id: `characterization-${id}`,
        source: 'notification',
        issuerHint: 'Bancolombia',
        title: 'Bancolombia',
        body,
        receivedAtISO,
      },
      { todayISO: TODAY_ISO },
    )
  }
  return { todayISO: TODAY_ISO, receivedAtISO, results }
}

export function produceReceiptGoldens(modules: DomainModules): Record<string, unknown> {
  const cases: Record<string, string> = {
    tirilla: receiptFixtures.tirilla,
    bankCapture: receiptFixtures.bankCapture,
    movementList: receiptFixtures.movementList,
    splitMonth: receiptFixtures.splitMonth,
    empty: receiptFixtures.empty,
  }
  const results: Record<string, unknown> = {}
  for (const [id, text] of Object.entries(cases)) {
    results[id] = modules.receipt.analyzeReceipt({
      text,
      receivedAtISO: '2026-12-05T15:30:00.000Z',
      todayISO: TODAY_ISO,
      source: 'document_scanner',
    })
  }
  return { todayISO: TODAY_ISO, receivedAtISO: '2026-12-05T15:30:00.000Z', results }
}

// ---------------------------------------------------------------------------
// Storage / repository
// ---------------------------------------------------------------------------

export function produceStorageGoldens(modules: DomainModules): Record<string, unknown> {
  const { kv, storage } = modules
  const results: Record<string, unknown> = {}

  const roundTrip = kv.createMemoryStore()
  storage.saveFinancialState(roundTrip, sampleState)
  const loaded = storage.loadFinancialState(roundTrip, TODAY_ISO)
  // Measure the byte length on a re-save of the loaded (normalized) state, not
  // on the fixture as-is: fixtures build `sampleState` from the baseline
  // backup module when the snapshot exists (v3, no goals) and from the repo
  // otherwise (v4, goals: []), which would make savedBytes differ by 11 bytes
  // depending on whether /tmp/opencode/sanquincena-baseline is present.
  const normalizedStore = kv.createMemoryStore()
  storage.saveFinancialState(normalizedStore, loaded)
  results.validRoundTrip = {
    savedBytes: new TextEncoder().encode(
      normalizedStore.getString(storage.FINANCIAL_STATE_KEY) ?? '',
    ).length,
    loaded,
  }

  const corrupt = kv.createMemoryStore({ [storage.FINANCIAL_STATE_KEY]: '{ not valid json' })
  results.corrupt = {
    loaded: storage.loadFinancialState(corrupt, TODAY_ISO),
    recovery: corrupt.getString(storage.RECOVERY_STATE_KEY) ?? null,
  }

  const { ledger: _ledger, ...withoutLedger } = sampleState
  const legacy = { ...withoutLedger, schemaVersion: 1 }
  const migration = kv.createMemoryStore({
    [storage.FINANCIAL_STATE_KEY]: JSON.stringify({ schemaVersion: 1, state: legacy }),
  })
  const migrated = storage.loadFinancialState(migration, TODAY_ISO)
  results.v1Migration = {
    schemaVersion: migrated.schemaVersion,
    ledgerCount: (migrated.ledger ?? []).length,
    ledgerKinds: (migrated.ledger ?? []).map((entry) => entry.kind),
    persistedAfterLoadBytes: new TextEncoder().encode(
      migration.getString(storage.FINANCIAL_STATE_KEY) ?? '',
    ).length,
    state: migrated,
  }

  const preserved = kv.createMemoryStore({
    [storage.FINANCIAL_STATE_KEY]: 'basura',
    [storage.RECOVERY_STATE_KEY]: '{"previous":true}',
  })
  storage.loadFinancialState(preserved, TODAY_ISO)
  results.recoveryPreserved = preserved.getString(storage.RECOVERY_STATE_KEY)

  const preferences = kv.createMemoryStore()
  results.preferencesDefaults = storage.loadPreferences(preferences)
  preferences.set(storage.PREFERENCES_KEY, '{"themeMode":"neon","defaultHorizonDays":7}')
  results.preferencesInvalid = storage.loadPreferences(preferences)
  storage.savePreferences(preferences, {
    themeMode: 'dark',
    defaultHorizonDays: 90,
    quickAddOverlayEnabled: true,
    experience: 'simple',
    experienceChosen: true,
    onboardingDismissed: false,
    remindersEnabled: false,
    hideAmountsInNotifications: false,
  })
  results.preferencesRoundTrip = storage.loadPreferences(preferences)

  const profile = kv.createMemoryStore()
  results.profileName = {
    saved: storage.saveProfileName(profile, '  '.padEnd(2) + 'Nombre '.repeat(10)),
    loaded: storage.loadProfileName(profile),
    cleared: storage.saveProfileName(profile, '   '),
    afterClear: profile.getString(storage.PROFILE_NAME_KEY) ?? null,
  }

  const resetStore = kv.createMemoryStore({
    [storage.FINANCIAL_STATE_KEY]: 'x',
    [storage.PREFERENCES_KEY]: 'y',
  })
  results.reset = storage.resetRepository(resetStore, TODAY_ISO)

  return { todayISO: TODAY_ISO, results }
}

// ---------------------------------------------------------------------------
// Recurrence
// ---------------------------------------------------------------------------

export function produceRecurrenceGoldens(modules: DomainModules): Record<string, unknown> {
  const states = {
    sample: sampleState,
    ledger802: buildLedgerState(802),
    ledger2000: buildLedgerState(2_000),
  }
  const results: Record<string, unknown> = {}
  for (const [id, state] of Object.entries(states)) {
    results[id] = {
      ledgerEntries: (state.ledger ?? []).length,
      patterns: modules.recurrence.detectRecurrencePatterns(state, TODAY_ISO),
    }
  }
  return { todayISO: TODAY_ISO, results }
}

// ---------------------------------------------------------------------------
// Golden file names shared by the generator and the tests
// ---------------------------------------------------------------------------

export const GOLDEN_FILES = {
  ledger: 'ledger.json',
  chat: 'chat.json',
  inbox: 'inbox.json',
  receipt: 'receipt.json',
  storage: 'storage.json',
  recurrence: 'recurrence.json',
} as const

export interface GoldenProducer {
  file: string
  produce: (modules: DomainModules) => Record<string, unknown>
}

export const GOLDEN_PRODUCERS: readonly GoldenProducer[] = [
  { file: GOLDEN_FILES.ledger, produce: produceLedgerGoldens },
  { file: GOLDEN_FILES.chat, produce: produceChatGoldens },
  { file: GOLDEN_FILES.inbox, produce: produceInboxGoldens },
  { file: GOLDEN_FILES.receipt, produce: produceReceiptGoldens },
  { file: GOLDEN_FILES.storage, produce: produceStorageGoldens },
  { file: GOLDEN_FILES.recurrence, produce: produceRecurrenceGoldens },
]
