import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { MovementDraft } from '../domain/chat/types'
import { formatCOP, formatSpanishDate } from '../domain/format'
import { captureDefaults } from '../domain/inbox/captureDefaults'
import {
  countUnseenInboxItems,
  createDefaultInboxSettings,
  createInboxItem,
  findInboxDuplicate,
  INBOX_SCHEMA_VERSION,
  type InboxItem,
  type InboxSettings,
  isOpenInboxItem,
  latestUnseenInboxItem,
  mergeInboxItems,
  pruneInboxItems,
} from '../domain/inbox/inboxItem'
import { analyzeMessage, reviewedBankResult } from '../domain/inbox/pipeline'
import type { EngineResult, MessageEnvelope } from '../domain/inbox/types'
import { applyInboxFallback, shouldFallbackInbox } from '../domain/localModel/inboxFallback'
import { INBOX_KEY, loadInboxDocument, saveInboxDocument } from '../storage/inboxRepository'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { finishModelReview, rememberModelReview } from '../storage/localModelRepository'
import { collectionIdsForReceipt } from './availableCollectionLinks'
import { useAnchorDateISO, useFinancialState, useTodayISO } from './financialSelectors'
import { type IgnoredInboxSnapshot, restoreIgnoredInboxItem } from './ignoredInboxUndo'
import { type InboxConfirmResult, registrationFromReceipt, useInboxActions } from './inboxActions'
import { useLocalModel } from './LocalModelStore'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from './movementRegistry'
import { rememberConfirmedTransfer } from './transferAssociations'
import { forgetTransferSource } from './transferMemory'

export interface IngestSummary {
  added: number
  merged: number
  duplicates: number
  rejected: number
  /**
   * Items created or merged by this batch, so the sync can publish prompts
   * without waiting for the next render. Rejected messages never appear.
   */
  promptCandidates: InboxItem[]
}

export interface InboxConfirmOptions {
  bankMatch?: import('../domain/inbox/bankResolution').BankMatch
  affectsCash?: boolean
  /** Proposal displayed when the user pressed the confirmation button. */
  displayedResult?: EngineResult
  reviewedDraft?: MovementDraft
  /**
   * Pocket displayed by the UI after account matching, history and manual edits.
   * Overrides the draft's default pocket for
   * plain movements. Ignored for card purchases/payments.
   */
  pocketId?: string
  /** Re-registers a movement flagged as a duplicate after an explicit override. */
  allowDuplicate?: boolean
  cardPurchase?: {
    debtId: string
    installmentsTotal: number
    interestFree?: boolean
  }
  cardPayment?: {
    debtId: string
  }
  receivableCollection?: import('../domain/collectionSplit').CollectionSplit
  linkedCollectionIds?: string[]
}

export interface InboxContextValue {
  resetInbox: () => void
  items: InboxItem[]
  settings: InboxSettings
  loaded: boolean
  pendingCount: number
  /** Open items that arrived after the inbox was last opened. */
  unseenCount: number
  /** Newest unseen open item, for ambient surfaces like the Hoy card. */
  latestUnseenItem: InboxItem | null
  /** Marks every currently open item as seen (called when the inbox opens). */
  markInboxSeen: () => void
  /**
   * Re-reads the shared document when another process (:inboxaction) wrote
   * it, so the main app never clobbers those changes with stale state.
   */
  reloadFromStorage: () => void
  ingestEnvelopes: (envelopes: readonly MessageEnvelope[]) => IngestSummary
  confirm: (itemId: string, options?: InboxConfirmOptions) => InboxConfirmResult
  ignore: (itemId: string) => void
  undo: (itemId: string) => boolean | undefined
  setCaptureEnabled: (enabled: boolean) => void
  setAllowedPackages: (packages: readonly string[]) => void
  setSmsCaptureEnabled: (enabled: boolean) => void
  setPromptOnCapture: (enabled: boolean) => void
}

const InboxContext = createContext<InboxContextValue | null>(null)

export interface InboxProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

interface MovementDetails {
  strongKey?: string
  softKey?: string
  amount?: number
  occurredAtISO?: string
  partyKey: string
}

function movementDetailsFor(item: InboxItem): MovementDetails {
  const result = item.result
  const observation =
    result.status === 'accepted' || result.status === 'review' ? result.observation : undefined
  const draft =
    result.status === 'accepted' || result.status === 'review' ? result.draft : undefined
  const amount = observation?.amount ?? draft?.amount
  const direction = observation?.direction ?? (draft?.kind === 'income' ? 'income' : 'expense')
  const occurredAtISO = observation?.occurredAtISO ?? draft?.startDateISO
  const party =
    observation !== undefined
      ? (observation.merchant ?? observation.payer ?? observation.location)
      : draft?.title

  return {
    strongKey: item.strongKey,
    softKey: item.softKey,
    ...(amount !== undefined && Number.isFinite(amount)
      ? { amount: direction === 'income' ? Math.abs(amount) : -Math.abs(amount) }
      : {}),
    ...(occurredAtISO !== undefined ? { occurredAtISO } : {}),
    partyKey: movementPartyKey(party),
  }
}

function duplicateErrorCopy(record: MovementRecord): string {
  const origin =
    record.sourceKind === 'receipt' ? 'desde un comprobante' : 'desde otro mensaje de la bandeja'
  return `Este movimiento ya se registró ${origin}. Si de verdad es otro movimiento, usa «Registrar de todos modos».`
}

function duplicateLabel(record: MovementRecord): string {
  return `${formatCOP(Math.abs(record.amount))} · ${formatSpanishDate(record.occurredAtISO, 'short')}`
}

export function InboxProvider({ children, store: propStore }: InboxProviderProps) {
  const todayISO = useTodayISO()
  const state = useFinancialState()
  const anchorDateISO = useAnchorDateISO()
  const localModel = useLocalModel()
  const localModelRef = useRef(localModel)
  localModelRef.current = localModel
  const fallbackQueueRef = useRef(Promise.resolve())
  const {
    confirmBank,
    confirm: confirmDraft,
    confirmCardPurchase,
    confirmCardPayment,
    confirmReceivableCollection,
    confirmCollectionLink,
    undo: undoReceipt,
  } = useInboxActions()

  const lastRawRef = useRef<string | undefined>(undefined)
  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    const baseStore = propStore ?? createMMKVStore('sanquincena.inbox')
    // Wrap the store like FinancialStore: every write through this provider
    // updates the remembered raw string. The :inboxaction confirmation sheet
    // writes the same MMKV document through its own store, so its changes
    // stay distinguishable from ours and reloadFromStorage can see them.
    const trackedStore: SyncKeyValueStore = {
      getString: (key) => baseStore.getString(key),
      set: (key, value) => {
        baseStore.set(key, value)
        if (key === INBOX_KEY) lastRawRef.current = value
      },
      remove: (key) => {
        baseStore.remove(key)
        if (key === INBOX_KEY) lastRawRef.current = undefined
      },
      clearAll: () => {
        baseStore.clearAll()
        lastRawRef.current = undefined
      },
    }
    lastRawRef.current = baseStore.getString(INBOX_KEY)
    storeRef.current = trackedStore
  }

  const [items, setItems] = useState<InboxItem[]>([])
  const [settings, setSettings] = useState<InboxSettings>(createDefaultInboxSettings)
  const [loaded, setLoaded] = useState(false)
  const [lastSeenAtISO, setLastSeenAtISO] = useState<string | undefined>(undefined)
  const itemsRef = useRef<InboxItem[]>(items)
  const settingsRef = useRef<InboxSettings>(settings)
  const lastSeenRef = useRef<string | undefined>(lastSeenAtISO)
  const ignoredSnapshotsRef = useRef(new Map<string, IgnoredInboxSnapshot>())
  const ignoredSnapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(false)
  itemsRef.current = items
  settingsRef.current = settings
  lastSeenRef.current = lastSeenAtISO

  useEffect(() => {
    mountedRef.current = true
    const loadedDocument = loadInboxDocument(storeRef.current!)
    setItems(loadedDocument.items)
    setSettings(loadedDocument.settings)
    setLastSeenAtISO(loadedDocument.lastSeenAtISO)
    setLoaded(true)
    return () => {
      mountedRef.current = false
      if (ignoredSnapshotTimerRef.current !== null) clearTimeout(ignoredSnapshotTimerRef.current)
      ignoredSnapshotsRef.current.clear()
    }
  }, [])

  const resetInbox = useCallback(() => {
    storeRef.current!.clearAll()
    if (ignoredSnapshotTimerRef.current !== null) clearTimeout(ignoredSnapshotTimerRef.current)
    ignoredSnapshotTimerRef.current = null
    ignoredSnapshotsRef.current.clear()
    itemsRef.current = []
    settingsRef.current = createDefaultInboxSettings()
    lastSeenRef.current = undefined
    setItems(itemsRef.current)
    setSettings(settingsRef.current)
    setLastSeenAtISO(undefined)
  }, [])

  const reloadFromStorage = useCallback(() => {
    const raw = storeRef.current!.getString(INBOX_KEY)
    // Most confirms/ignores happen without an external write: skip parsing,
    // state updates and the re-render when the raw document is unchanged.
    if (raw === lastRawRef.current) return
    const reloaded = loadInboxDocument(storeRef.current!)
    lastRawRef.current = raw
    itemsRef.current = reloaded.items
    settingsRef.current = reloaded.settings
    lastSeenRef.current = reloaded.lastSeenAtISO
    setItems(reloaded.items)
    setSettings(reloaded.settings)
    setLastSeenAtISO(reloaded.lastSeenAtISO)
  }, [])

  const persist = useCallback(
    (
      nextItems: InboxItem[],
      nextSettings: InboxSettings,
      nextLastSeenAtISO: string | undefined = lastSeenRef.current,
    ) => {
      const pruned = pruneInboxItems(nextItems, new Date().toISOString())
      saveInboxDocument(storeRef.current!, {
        schemaVersion: INBOX_SCHEMA_VERSION,
        items: pruned,
        settings: nextSettings,
        ...(nextLastSeenAtISO !== undefined ? { lastSeenAtISO: nextLastSeenAtISO } : {}),
      })
      itemsRef.current = pruned
      settingsRef.current = nextSettings
      lastSeenRef.current = nextLastSeenAtISO
      setItems(pruned)
      setSettings(nextSettings)
      setLastSeenAtISO(nextLastSeenAtISO)
    },
    [],
  )

  const enrichReview = useCallback(
    async (target: InboxItem, envelope: MessageEnvelope, todayISO: string) => {
      // The confirmation sheet writes this same document from :inboxaction.
      // Enrichment is slow, so read the newest version before deciding and
      // before persisting; a stale snapshot would turn a registration the
      // sheet just made back into a pending item.
      reloadFromStorage()
      const model = localModelRef.current
      const current = itemsRef.current.find((entry) => entry.id === target.id)
      if (current === undefined) return
      const base = current.result
      if (
        base.status !== 'review' ||
        !mountedRef.current ||
        !model.enabled ||
        !model.status.installed
      ) {
        return
      }

      const issuerHint =
        typeof envelope.issuerHint === 'string' ? envelope.issuerHint : base.observation?.issuerId
      const raw = await model.inferInbox(envelope.body, todayISO, issuerHint).catch(() => 'error')
      const latest = itemsRef.current.find((entry) => entry.id === target.id)
      if (
        !mountedRef.current ||
        !localModelRef.current.enabled ||
        !localModelRef.current.status.installed ||
        latest === undefined ||
        latest.result.status !== 'review'
      ) {
        return
      }

      const result = raw === null ? null : applyInboxFallback(raw, envelope, base)
      if (result?.status === 'rejected' && (result.reason === 'otp' || result.reason === 'login'))
        return
      if (
        result?.status !== 'review' ||
        result.observation?.currency !== 'COP' ||
        (base.reason === 'missing_merchant' && result.observation.merchant === undefined)
      ) {
        model.recordMiss({
          task: 'INBOX',
          text: envelope.body,
          lexicalIntent: base.reason,
          modelOutput: raw ?? 'null',
          todayISO,
        })
        return
      }

      const enriched: InboxItem = {
        ...latest,
        result,
        strongKey: result.identity?.strongKey,
        softKey: result.identity?.softKey,
      }
      const others = itemsRef.current.filter((entry) => entry.id !== target.id)
      // A guessed identity alone must not merge or hide a captured message.
      if (findInboxDuplicate(others, enriched, new Date().toISOString()) !== null) return
      if (raw !== null) {
        rememberModelReview(enriched, {
          task: 'INBOX',
          lexicalIntent: base.reason,
          modelOutput: raw,
        })
      }
      persist(
        itemsRef.current.map((entry) => (entry.id === target.id ? enriched : entry)),
        settingsRef.current,
      )
    },
    [persist, reloadFromStorage],
  )

  const ingestEnvelopes = useCallback(
    (envelopes: readonly MessageEnvelope[]): IngestSummary => {
      // The confirmation sheet may have resolved items while the app was
      // backgrounded; pick those writes up before merging new messages.
      reloadFromStorage()
      const summary: IngestSummary = {
        added: 0,
        merged: 0,
        duplicates: 0,
        rejected: 0,
        promptCandidates: [],
      }
      const promptCandidates = new Map<string, InboxItem>()
      const createdAtISO = new Date().toISOString()
      let next = itemsRef.current
      const model = localModelRef.current
      const canInfer = model.enabled && model.status.installed
      const reviews: { item: InboxItem; envelope: MessageEnvelope }[] = []

      for (const envelope of envelopes) {
        const result = analyzeMessage(envelope, { todayISO })
        if (result.status === 'rejected') {
          summary.rejected += 1
          continue
        }

        const candidate = createInboxItem(envelope, result, createdAtISO)
        if (candidate === null) {
          summary.rejected += 1
          continue
        }

        const duplicate = findInboxDuplicate(next, candidate, createdAtISO)
        if (duplicate !== null) {
          if (isOpenInboxItem(duplicate.item)) {
            const merged = mergeInboxItems(duplicate.item, candidate)
            next = next.map((item) => (item.id === duplicate.item.id ? merged : item))
            if (canInfer && merged.result === result && shouldFallbackInbox(result, envelope)) {
              reviews.push({ item: merged, envelope })
            }
            // Last merge wins for a repeated id inside one batch.
            promptCandidates.set(merged.id, merged)
            summary.merged += 1
          } else {
            summary.duplicates += 1
          }
          continue
        }

        next = [candidate, ...next]
        if (canInfer && shouldFallbackInbox(result, envelope)) {
          reviews.push({ item: candidate, envelope })
        }
        promptCandidates.set(candidate.id, candidate)
        summary.added += 1
      }

      if (summary.added > 0 || summary.merged > 0) {
        persist(next, settingsRef.current)
      }
      // Native intake drains its queue immediately. Persist the lexical review
      // first, then infer one at a time so a burst does not exhaust the native timeout.
      for (const { item, envelope } of reviews) {
        fallbackQueueRef.current = fallbackQueueRef.current
          .then(() => enrichReview(item, envelope, todayISO))
          .catch(() => {
            // Keep the saved lexical review if optional enrichment fails.
          })
      }
      return { ...summary, promptCandidates: [...promptCandidates.values()] }
    },
    [enrichReview, persist, reloadFromStorage, todayISO],
  )

  const confirm = useCallback(
    (itemId: string, options?: InboxConfirmOptions): InboxConfirmResult => {
      reloadFromStorage()
      const item = itemsRef.current.find((entry) => entry.id === itemId)
      if (
        item === undefined ||
        (!isOpenInboxItem(item) && !(item.status === 'ignored' && options?.linkedCollectionIds))
      ) {
        return { ok: false, error: 'Este mensaje ya no está pendiente.' }
      }
      if (options?.displayedResult !== undefined && options.displayedResult !== item.result) {
        const error = 'La sugerencia cambió. Revísala y vuelve a confirmar.'
        persist(
          itemsRef.current.map((entry) => (entry === item ? { ...entry, error } : entry)),
          settingsRef.current,
        )
        return { ok: false, error }
      }
      const result = options?.reviewedDraft
        ? reviewedBankResult(item.result, options.reviewedDraft)
        : item.result
      if (
        !result ||
        result.status === 'rejected' ||
        result.observation?.currency !== 'COP' ||
        (!options?.bankMatch &&
          (result.observation.type === 'card_payment') !== Boolean(options?.cardPayment))
      ) {
        return { ok: false, error: 'Revisa el mensaje antes de registrarlo.' }
      }
      // Keep the original envelope keys for repeated notifications. The movement
      // registry matches the corrected transaction against other sources.
      const details = movementDetailsFor({ ...item, result, ...result.identity })
      const observation = result.observation
      const draft =
        result.draft &&
        !options?.reviewedDraft &&
        !options?.bankMatch &&
        !options?.receivableCollection &&
        !options?.linkedCollectionIds
          ? captureDefaults(state, todayISO, result.draft, observation)
          : result.draft
      const isCardPayment = observation.type === 'card_payment'
      if (
        options?.pocketId &&
        !options.cardPurchase &&
        !isCardPayment &&
        !options.bankMatch &&
        !options.receivableCollection &&
        !options.linkedCollectionIds &&
        !state.pockets.some((p) => !p.archived && p.id === options.pocketId)
      ) {
        return {
          ok: false,
          error: 'El bolsillo ya no está disponible. Elige otro para registrar el gasto.',
        }
      }
      if (!isCardPayment && draft === undefined) {
        return { ok: false, error: 'Este mensaje necesita revisión antes de registrarse.' }
      }

      const duplicate = findRegisteredDuplicate({
        ...details,
        excludeSource: { kind: 'inbox', id: item.id },
      })
      if (
        duplicate !== undefined &&
        options?.allowDuplicate !== true &&
        options?.bankMatch?.kind !== 'existing'
      ) {
        persist(
          itemsRef.current.map((entry) =>
            entry.id === itemId
              ? {
                  ...entry,
                  duplicateOf: {
                    kind: duplicate.sourceKind === 'assistant' ? 'movement' : duplicate.sourceKind,
                    id: duplicate.sourceId,
                    label: duplicateLabel(duplicate),
                  },
                  error: undefined,
                }
              : entry,
          ),
          settingsRef.current,
        )
        return { ok: false, error: duplicateErrorCopy(duplicate) }
      }

      const affectsCash = options?.affectsCash ?? observation.occurredAtISO >= anchorDateISO

      if (
        (options?.receivableCollection || options?.linkedCollectionIds) &&
        (observation.direction !== 'income' || options.cardPayment || options.cardPurchase)
      )
        return { ok: false, error: 'Solo puedes vincular un ingreso.' }
      const outcome = options?.bankMatch
        ? confirmBank({ match: options.bankMatch, observation, affectsCash })
        : options?.linkedCollectionIds
          ? confirmCollectionLink(
              options.linkedCollectionIds,
              observation.amount,
              observation.occurredAtISO,
            )
          : options?.cardPayment !== undefined
            ? confirmCardPayment(options.cardPayment.debtId, observation.amount, affectsCash)
            : options?.receivableCollection !== undefined
              ? confirmReceivableCollection({
                  ...options.receivableCollection,
                  amount: observation.amount,
                  pocketId: options.pocketId ?? draft?.pocketId,
                  dateISO: observation.occurredAtISO,
                  affectsCash,
                })
              : options?.cardPurchase !== undefined && draft !== undefined
                ? confirmCardPurchase(
                    options.cardPurchase.debtId,
                    draft,
                    options.cardPurchase.installmentsTotal,
                    options.cardPurchase.interestFree,
                  )
                : confirmDraft(
                    options?.pocketId !== undefined
                      ? { ...draft!, pocketId: options.pocketId }
                      : draft!,
                    { affectsCash },
                  )
      if (!outcome.ok) {
        persist(
          itemsRef.current.map((entry) =>
            entry.id === itemId
              ? { ...entry, error: outcome.error ?? 'No se pudo registrar el movimiento.' }
              : entry,
          ),
          settingsRef.current,
        )
        return outcome
      }

      const registration = registrationFromReceipt(outcome.receipt)
      rememberConfirmedTransfer(state, observation, outcome.receipt, item.id)
      if (registration?.kind === 'movement' && draft) {
        registration.category = draft.category
        registration.pocketId = options?.pocketId ?? draft.pocketId
      }
      if (registration?.kind === 'collection_link' && item.status === 'ignored')
        registration.wasIgnored = true
      if (details.amount !== undefined && details.occurredAtISO !== undefined) {
        recordRegisteredMovement({
          strongKey: details.strongKey,
          softKey: details.softKey,
          amount: details.amount,
          occurredAtISO: details.occurredAtISO,
          partyKey: details.partyKey,
          sourceKind: 'inbox',
          sourceId: item.id,
          collectionIds: collectionIdsForReceipt(outcome.receipt),
        })
      }
      ignoredSnapshotsRef.current.delete(itemId)
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: 'registered',
                result,
                registration,
                duplicateOf: undefined,
                rawBody: undefined,
                resolvedAtISO: new Date().toISOString(),
                error: undefined,
              }
            : entry,
        ),
        settingsRef.current,
      )
      return outcome
    },
    [
      confirmCardPayment,
      confirmCardPurchase,
      confirmBank,
      confirmDraft,
      confirmReceivableCollection,
      confirmCollectionLink,
      persist,
      reloadFromStorage,
      anchorDateISO,
      state,
      todayISO,
    ],
  )

  const ignore = useCallback(
    (itemId: string) => {
      reloadFromStorage()
      const item = itemsRef.current.find((entry) => entry.id === itemId)
      if (!item || !isOpenInboxItem(item)) return
      // Keep the raw body only in memory so a quick Undo can restore the
      // message without persisting it again for ignored items.
      if (ignoredSnapshotTimerRef.current !== null) clearTimeout(ignoredSnapshotTimerRef.current)
      ignoredSnapshotsRef.current.clear()
      const resolvedAtISO = new Date().toISOString()
      ignoredSnapshotsRef.current.set(itemId, {
        ...(item.rawBody !== undefined ? { rawBody: item.rawBody } : {}),
        status: item.status === 'review' ? 'review' : 'pending',
        resolvedAtISO,
      })
      // The undo banner lasts eight seconds; keep a short grace period for
      // its exit and then release the sensitive message body from memory.
      ignoredSnapshotTimerRef.current = setTimeout(() => {
        ignoredSnapshotsRef.current.clear()
        ignoredSnapshotTimerRef.current = null
      }, 9000)
      persist(
        itemsRef.current.map((entry) =>
          entry === item
            ? {
                ...entry,
                status: 'ignored',
                rawBody: undefined,
                resolvedAtISO,
                error: undefined,
              }
            : entry,
        ),
        settingsRef.current,
      )
      if (!item.duplicateOf) {
        finishModelReview(item, item.rawBody, todayISO, localModelRef.current, 'ignored')
      }
    },
    [persist, reloadFromStorage, todayISO],
  )

  const undo = useCallback(
    (itemId: string) => {
      reloadFromStorage()
      const item = itemsRef.current.find((entry) => entry.id === itemId)
      if (item === undefined) return
      if (item.status === 'ignored') {
        const snapshot = ignoredSnapshotsRef.current.get(itemId)
        const restored = restoreIgnoredInboxItem(item, snapshot)
        if (!restored) return false
        persist(
          itemsRef.current.map((entry) => (entry.id === itemId ? restored : entry)),
          settingsRef.current,
        )
        if (ignoredSnapshotTimerRef.current !== null) clearTimeout(ignoredSnapshotTimerRef.current)
        ignoredSnapshotTimerRef.current = null
        ignoredSnapshotsRef.current.delete(itemId)
        return true
      }
      if (item.status !== 'registered') return
      const registration = item.registration
      if (registration === undefined) return

      let reversed: ReturnType<typeof undoReceipt>
      if (registration.kind === 'bank_match' && registration.bank) {
        reversed = undoReceipt({
          kind: 'bank_match',
          bank: registration.bank,
          affectsCash: registration.affectsCash,
          summary: '',
        })
      } else if (
        registration.kind === 'card_purchase' &&
        registration.debtId !== undefined &&
        registration.planId !== undefined
      ) {
        reversed = undoReceipt({
          kind: 'card_purchase',
          summary: '',
          debtId: registration.debtId,
          planId: registration.planId,
        })
      } else if (registration.kind === 'card_payment' && registration.debtId !== undefined) {
        reversed = undoReceipt({
          kind: 'card_payment',
          paymentId: registration.paymentId,
          summary: '',
          debtId: registration.debtId,
          affectsCash: registration.affectsCash,
        })
      } else if (
        registration.kind === 'receivable_collection' &&
        registration.receivableId !== undefined &&
        registration.collectionId !== undefined
      ) {
        reversed = undoReceipt({
          kind: 'receivable_collection',
          summary: '',
          receivableId: registration.receivableId,
          collectionId: registration.collectionId,
          pocketId: registration.pocketId ?? 'operating',
          affectsCash: registration.affectsCash,
          settled: false,
        })
      } else if (
        registration.affectsCash &&
        registration.ruleId !== undefined &&
        registration.occurrenceKey !== undefined
      ) {
        reversed = undoReceipt({
          kind: 'chat',
          summary: '',
          chat: {
            summary: '',
            undo: {
              kind: 'register_and_pay',
              ruleId: registration.ruleId,
              occurrenceKey: registration.occurrenceKey,
            },
          },
        })
      } else if (
        !registration.affectsCash &&
        registration.ruleId !== undefined &&
        registration.occurrenceKey !== undefined &&
        registration.effectiveDateISO !== undefined
      ) {
        reversed = undoReceipt({
          kind: 'history',
          summary: '',
          ruleId: registration.ruleId,
          occurrenceKey: registration.occurrenceKey,
          effectiveDateISO: registration.effectiveDateISO,
        })
      } else if (registration.kind !== 'collection_link') {
        return
      }

      if (reversed && !reversed.ok) {
        const error = reversed.error ?? 'No se pudo deshacer.'
        persist(
          itemsRef.current.map((row) => (row.id === itemId ? { ...row, error } : row)),
          settingsRef.current,
        )
        return false
      }
      removeRegisteredMovement('inbox', itemId)
      forgetTransferSource(itemId)
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: registration.wasIgnored
                  ? 'ignored'
                  : entry.result.status === 'accepted'
                    ? 'pending'
                    : 'review',
                registration: undefined,
                duplicateOf: undefined,
                resolvedAtISO: undefined,
                error: undefined,
              }
            : entry,
        ),
        settingsRef.current,
      )
      return true
    },
    [persist, reloadFromStorage, undoReceipt],
  )

  const setCaptureEnabled = useCallback(
    (enabled: boolean) => {
      persist(itemsRef.current, { ...settingsRef.current, captureEnabled: enabled })
    },
    [persist],
  )

  const setAllowedPackages = useCallback(
    (packages: readonly string[]) => {
      const unique = [
        ...new Set(packages.map((entry) => entry.trim()).filter((entry) => entry !== '')),
      ]
      persist(itemsRef.current, { ...settingsRef.current, allowedPackages: unique })
    },
    [persist],
  )

  const setSmsCaptureEnabled = useCallback(
    (enabled: boolean) => {
      persist(itemsRef.current, { ...settingsRef.current, smsCaptureEnabled: enabled })
    },
    [persist],
  )

  const setPromptOnCapture = useCallback(
    (enabled: boolean) => {
      persist(itemsRef.current, { ...settingsRef.current, promptOnCapture: enabled })
    },
    [persist],
  )

  const pendingCount = items.filter(isOpenInboxItem).length

  const unseenCount = countUnseenInboxItems(items, lastSeenAtISO)
  const latestUnseenItem = latestUnseenInboxItem(items, lastSeenAtISO)

  const markInboxSeen = useCallback(() => {
    // Advance the mark to the newest open item (not wall-clock now) so an
    // item ingested in the same beat is never skipped unseen.
    let newestOpenAtISO: string | undefined
    for (const item of itemsRef.current) {
      if (!isOpenInboxItem(item)) continue
      if (newestOpenAtISO === undefined || item.createdAtISO > newestOpenAtISO) {
        newestOpenAtISO = item.createdAtISO
      }
    }
    if (newestOpenAtISO === undefined) return
    if (lastSeenRef.current !== undefined && newestOpenAtISO <= lastSeenRef.current) return
    persist(itemsRef.current, settingsRef.current, newestOpenAtISO)
  }, [persist])

  const value = useMemo<InboxContextValue>(
    () => ({
      items,
      settings,
      loaded,
      pendingCount,
      unseenCount,
      latestUnseenItem,
      markInboxSeen,
      reloadFromStorage,
      ingestEnvelopes,
      resetInbox,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
      setSmsCaptureEnabled,
      setPromptOnCapture,
    }),
    [
      items,
      settings,
      loaded,
      pendingCount,
      unseenCount,
      latestUnseenItem,
      markInboxSeen,
      reloadFromStorage,
      ingestEnvelopes,
      resetInbox,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
      setSmsCaptureEnabled,
      setPromptOnCapture,
    ],
  )

  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>
}

export function useInbox(): InboxContextValue {
  const context = useContext(InboxContext)
  if (context === null) {
    throw new Error('useInbox debe utilizarse dentro de un InboxProvider.')
  }
  return context
}

/** Nullable variant for ambient surfaces (the floating header dot) that may render without the provider. */
export function useInboxOptional(): InboxContextValue | null {
  return useContext(InboxContext)
}
