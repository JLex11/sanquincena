import { ReceiptScanner, type ScanSession } from 'app-receiptscanner'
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
import { validateDraft } from '../domain/chat/draft'
import type { MovementDraft } from '../domain/chat/types'
import { daysBetweenISO } from '../domain/format'
import type { InboxItem } from '../domain/inbox/inboxItem'
import { applyReceiptFallback, shouldFallbackReceipt } from '../domain/localModel/receiptFallback'
import { withConfirmedDraft } from '../domain/receipt/confirm'
import { isFutureDate } from '../domain/receipt/dates'
import { findLedgerDuplicate } from '../domain/receipt/identity'
import { analyzeReceipt } from '../domain/receipt/pipeline'
import { merchantKey } from '../domain/receipt/text'
import type { ReceiptAnalysis, ReceiptObservation } from '../domain/receipt/types'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { finishModelReview, rememberModelReview } from '../storage/localModelRepository'
import {
  createDefaultReceiptSettings,
  isOpenReceipt,
  loadReceiptDocumentWithStatus,
  pruneReceiptItems,
  RECEIPT_RECOVERY_KEY,
  type ReceiptItem,
  type ReceiptSettings,
  saveReceiptDocument,
} from '../storage/receiptRepository'
import { afterFirstPaint } from './afterFirstPaint'
import { useAnchorDateISO, useLedger, useTodayISO } from './financialSelectors'
import { useInbox } from './InboxStore'
import { type InboxConfirmResult, registrationFromReceipt, useInboxActions } from './inboxActions'
import { useLocalModel } from './LocalModelStore'
import {
  clearRegisteredMovementsByKind,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from './movementRegistry'
import { keepFileNamesForOpenReceipts } from './receiptPruning'

export interface ReceiptAddSummary {
  added: string[]
  duplicates: number
  /** User-facing copy when nothing could be imported. */
  error?: string
  /** Shared-image destination preselected natively ('vehicle_document'), when any. */
  destination?: string
  /** Set when the single shared item was held for the destination chooser. */
  heldItemId?: string
}

export interface ReceiptConfirmResult extends InboxConfirmResult {}

export interface ReceiptContextValue {
  items: ReceiptItem[]
  settings: ReceiptSettings
  loaded: boolean
  openCount: number
  processingCount: number
  supportsCamera: boolean
  addSession: (session: ScanSession, options?: { combine?: boolean }) => ReceiptAddSummary
  scanDocument: (maxPages: number) => Promise<ReceiptAddSummary>
  pickImages: (maxImages: number) => Promise<ReceiptAddSummary>
  takePhoto: () => Promise<ReceiptAddSummary>
  pasteImage: () => Promise<ReceiptAddSummary>
  importSharedImages: (options?: { holdForDestination?: boolean }) => Promise<ReceiptAddSummary>
  confirm: (
    id: string,
    draft: MovementDraft,
    options?: {
      affectsCash?: boolean
      cardPurchase?: {
        debtId: string
        installmentsTotal: number
        interestFree?: boolean
      }
      cardPayment?: {
        debtId: string
      }
    },
  ) => ReceiptConfirmResult
  ignore: (id: string) => void
  undo: (id: string) => void
  retry: (id: string) => void
  /** Releases a held shared image back to the receipt queue (destination chosen). */
  releaseSharedDestination: (id: string) => void
  setAutoRegister: (enabled: boolean) => void
  setImageRetentionDays: (days: number) => void
  clearAll: (resetSettings?: boolean) => void
  imagePath: (fileName: string) => string
}

const ReceiptContext = createContext<ReceiptContextValue | null>(null)

export interface ReceiptProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

const AUTO_REGISTER_CONFIDENCE = 0.85
const OCR_TIMEOUT_MS = 20_000
/**
 * The local-model fallback has no native timeout of its own: without this
 * guard a lost bridge promise (app backgrounded mid-inference) would leave
 * the item in `processing` forever and stall the whole queue behind it.
 */
const RECEIPT_MODEL_TIMEOUT_MS = 30_000
const QUEUE_WATCHDOG_MS = 10_000

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * OCR runs through the native bridge, which can lose a promise when the app is
 * backgrounded mid-scan. Reject instead of leaving the whole queue stuck.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('La lectura tardó demasiado.')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function describeProcessingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/no such file|enoent|file.*not found|no se pudo abrir la imagen/i.test(message)) {
    return 'La imagen ya no está disponible. Agrega la captura de nuevo.'
  }
  if (/tard[oó] demasiado/i.test(message)) {
    return 'La lectura tardó demasiado. Reintenta el comprobante.'
  }
  if (/c[aá]mara|permission|permiso/i.test(message)) {
    return 'No se pudo usar la cámara. Revisa los permisos e intenta de nuevo.'
  }
  return 'No se pudo leer el comprobante. Intenta con una foto más clara.'
}

function identityForAnalysis(analysis: ReceiptAnalysis | undefined) {
  if (analysis === undefined || analysis.status === 'rejected') return undefined
  return analysis.identity
}

function observationForAnalysis(
  analysis: ReceiptAnalysis | undefined,
): ReceiptObservation | undefined {
  if (analysis === undefined || analysis.status === 'rejected') return undefined
  return analysis.observation
}

/**
 * Feeds the shared registry so a later bank notification for the same movement
 * is flagged in the bandeja instead of being counted twice.
 */
function recordReceiptMovement(
  itemId: string,
  analysis: ReceiptAnalysis | undefined,
  draft?: MovementDraft,
): void {
  const observation = observationForAnalysis(analysis)
  const identity = identityForAnalysis(analysis)
  if (observation !== undefined && observation.amount !== undefined) {
    const amount = Math.abs(observation.amount)
    recordRegisteredMovement({
      strongKey: identity?.strongKey,
      softKey: identity?.softKey,
      amount: observation.direction === 'income' ? amount : -amount,
      occurredAtISO: observation.occurredAtISO,
      partyKey: merchantKey(observation.merchant),
      sourceKind: 'receipt',
      sourceId: itemId,
    })
    return
  }
  // A review without observation (multiple_transactions, unreadable capture)
  // is confirmed entirely from the form; register that draft so a later bank
  // notification still gets the duplicate warning.
  if (draft?.amount !== undefined && draft.startDateISO !== undefined) {
    recordRegisteredMovement({
      amount: draft.kind === 'income' ? Math.abs(draft.amount) : -Math.abs(draft.amount),
      occurredAtISO: draft.startDateISO,
      partyKey: merchantKey(draft.title),
      sourceKind: 'receipt',
      sourceId: itemId,
    })
  }
}

function matchesInboxObservation(inboxItem: InboxItem, observation: ReceiptObservation): boolean {
  if (inboxItem.result.status === 'rejected') return false
  const other = inboxItem.result.observation
  if (other === undefined) return false
  if (observation.amount === undefined || other.amount !== observation.amount) return false
  if (Math.abs(daysBetweenISO(other.occurredAtISO, observation.occurredAtISO)) > 1) return false
  const otherParty = merchantKey(other.merchant ?? other.payer ?? other.location)
  const ownParty = merchantKey(observation.merchant)
  if (otherParty === '' || ownParty === '') return true
  return otherParty === ownParty || otherParty.includes(ownParty) || ownParty.includes(otherParty)
}

function duplicateAnalysis(original: ReceiptAnalysis): ReceiptAnalysis {
  if (original.status === 'rejected') return original
  const observation =
    original.observation !== undefined
      ? {
          ...original.observation,
          warnings: [...original.observation.warnings, 'possible_duplicate' as const],
        }
      : undefined
  return {
    status: 'review',
    ...(observation !== undefined ? { observation } : {}),
    ...(original.draft !== undefined ? { draft: original.draft } : {}),
    reason: 'duplicate_suspected',
    confidence: original.confidence,
    ...(original.identity !== undefined ? { identity: original.identity } : {}),
  }
}

/** Oldest queued capture in one pass, preserving the previous stable sort order. */
export function nextQueuedReceipt(items: readonly ReceiptItem[]): ReceiptItem | undefined {
  let next: ReceiptItem | undefined
  for (const item of items) {
    if (item.status !== 'queued') continue
    // Held shared images wait for the destination chooser; never OCR them.
    if (item.awaitingDestination === true) continue
    if (next === undefined || item.createdAtISO < next.createdAtISO) next = item
  }
  return next
}

export function ReceiptProvider({ children, store: propStore }: ReceiptProviderProps) {
  const todayISO = useTodayISO()
  const anchorDateISO = useAnchorDateISO()
  const ledger = useLedger()
  const { items: inboxItems } = useInbox()
  const localModel = useLocalModel()
  const {
    confirm: confirmDraft,
    confirmCardPurchase,
    confirmCardPayment,
    undo: undoReceipt,
  } = useInboxActions()

  const scanner = useMemo(() => new ReceiptScanner(), [])
  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore('sanquincena.receipts')
  }

  const [items, setItems] = useState<ReceiptItem[]>([])
  const [settings, setSettings] = useState<ReceiptSettings>(createDefaultReceiptSettings)
  const [loaded, setLoaded] = useState(false)
  const itemsRef = useRef<ReceiptItem[]>(items)
  const settingsRef = useRef<ReceiptSettings>(settings)
  const mountedRef = useRef(true)
  const processingRef = useRef(false)
  const corruptedRef = useRef(false)
  const anchorDateRef = useRef(anchorDateISO)
  const todayRef = useRef(todayISO)
  const inboxItemsRef = useRef(inboxItems)
  const ledgerRef = useRef(ledger)
  const confirmDraftRef = useRef(confirmDraft)
  const localModelRef = useRef(localModel)

  itemsRef.current = items
  settingsRef.current = settings
  anchorDateRef.current = anchorDateISO
  todayRef.current = todayISO
  inboxItemsRef.current = inboxItems
  ledgerRef.current = ledger
  confirmDraftRef.current = confirmDraft
  localModelRef.current = localModel

  const persist = useCallback((nextItems: ReceiptItem[], nextSettings: ReceiptSettings) => {
    const pruned = pruneReceiptItems(nextItems, new Date().toISOString())
    saveReceiptDocument(storeRef.current!, {
      schemaVersion: 1,
      items: pruned,
      settings: nextSettings,
    })
    itemsRef.current = pruned
    settingsRef.current = nextSettings
    setItems(pruned)
    setSettings(nextSettings)
  }, [])

  const patchItem = useCallback(
    (id: string, patch: Partial<ReceiptItem>) => {
      persist(
        itemsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        settingsRef.current,
      )
    },
    [persist],
  )

  useEffect(() => {
    mountedRef.current = true
    const loadedResult = loadReceiptDocumentWithStatus(storeRef.current!)
    const loadedDocument = loadedResult.document
    corruptedRef.current = loadedResult.corrupted
    if (loadedResult.corrupted && loadedResult.raw !== undefined) {
      storeRef.current!.set(RECEIPT_RECOVERY_KEY, loadedResult.raw)
    }
    const recovered = pruneReceiptItems(
      loadedDocument.items.map((item) => {
        const base =
          item.status === 'processing'
            ? { ...item, status: 'queued' as const, error: undefined }
            : item
        // Registered receipts no longer need their OCR text; drop it so it
        // is not retained (and persisted) for the whole retention window.
        return base.status === 'registered' && base.ocrText !== undefined
          ? { ...base, ocrText: undefined }
          : base
      }),
      new Date().toISOString(),
    )
    setItems(recovered)
    setSettings(loadedDocument.settings)
    setLoaded(true)
    itemsRef.current = recovered
    settingsRef.current = loadedDocument.settings
    // Only persist when loading normalized something (a crashed OCR pass or
    // expired images). Rewriting the document on every launch was pure I/O.
    const loadedItems = new Set(loadedDocument.items)
    const unchanged =
      !loadedResult.corrupted &&
      recovered.length === loadedDocument.items.length &&
      recovered.every((item) => loadedItems.has(item))
    const cancelPersist = unchanged
      ? undefined
      : afterFirstPaint(() => {
          if (!mountedRef.current) return
          saveReceiptDocument(storeRef.current!, {
            schemaVersion: 1,
            items: recovered,
            settings: loadedDocument.settings,
          })
        })

    return () => {
      mountedRef.current = false
      cancelPersist?.()
    }
  }, [])

  useEffect(() => {
    if (!loaded || corruptedRef.current) return
    return afterFirstPaint(() => {
      try {
        const prune =
          typeof scanner.pruneFilesKeeping === 'function'
            ? scanner.pruneFilesKeeping(
                settings.imageRetentionDays,
                keepFileNamesForOpenReceipts(itemsRef.current),
              )
            : scanner.pruneFiles(settings.imageRetentionDays)
        void prune.catch(() => {
          // Pruning is best-effort; a locked file is retried on the next launch.
        })
      } catch {
        // A JS reload can run ahead of an older native binary.
      }
    })
  }, [loaded, scanner, settings.imageRetentionDays])

  const findDuplicate = useCallback(
    (item: ReceiptItem, analysis: ReceiptAnalysis): ReceiptItem['duplicateOf'] => {
      if (analysis.status === 'rejected') return undefined
      const observation = analysis.observation
      if (observation === undefined) return undefined
      const identity = analysis.identity

      const exact = itemsRef.current.find(
        (other) =>
          other.id !== item.id &&
          other.contentHash === item.contentHash &&
          other.status !== 'ignored',
      )
      if (exact !== undefined) return { kind: 'receipt', id: exact.id }

      if (identity !== undefined) {
        for (const other of itemsRef.current) {
          if (other.id === item.id || other.status === 'ignored') continue
          const otherIdentity = identityForAnalysis(other.analysis)
          if (otherIdentity === undefined) continue
          if (
            otherIdentity.strongKey === identity.strongKey ||
            otherIdentity.softKey === identity.softKey
          ) {
            return { kind: 'receipt', id: other.id }
          }
        }

        for (const inboxItem of inboxItemsRef.current) {
          if (inboxItem.status === 'ignored') continue
          if (
            (inboxItem.strongKey !== undefined && inboxItem.strongKey === identity.strongKey) ||
            (inboxItem.softKey !== undefined && inboxItem.softKey === identity.softKey) ||
            matchesInboxObservation(inboxItem, observation)
          ) {
            return { kind: 'inbox', id: inboxItem.id }
          }
        }
      }

      const ledgerMatch = findLedgerDuplicate(ledgerRef.current, observation)
      if (ledgerMatch !== undefined) return { kind: 'ledger', id: ledgerMatch.id }
      return undefined
    },
    [],
  )

  const processItem = useCallback(
    async (item: ReceiptItem) => {
      patchItem(item.id, { status: 'processing', error: undefined })
      const processingItem = itemsRef.current.find((entry) => entry.id === item.id)
      const isCurrent = () =>
        mountedRef.current &&
        processingItem !== undefined &&
        itemsRef.current.includes(processingItem)

      try {
        let text = ''
        let duration = 0
        for (const fileName of item.pageFileNames) {
          const result = await withTimeout(scanner.recognize(fileName), OCR_TIMEOUT_MS)
          if (!isCurrent()) return
          text = text === '' ? result.text : `${text}\n${result.text}`
          duration += result.durationMs
        }

        const input = {
          text,
          receivedAtISO: new Date().toISOString(),
          todayISO: todayRef.current,
          source: item.source,
        }
        const lexical = analyzeReceipt(input)
        let analysis = lexical
        let duplicate = findDuplicate(item, lexical)
        const model = localModelRef.current
        if (
          duplicate === undefined &&
          lexical.status === 'review' &&
          shouldFallbackReceipt(lexical) &&
          model.enabled &&
          model.status.installed
        ) {
          let rawJson: string | null
          try {
            rawJson = await withTimeout(
              model.inferReceipt(text, input.todayISO),
              RECEIPT_MODEL_TIMEOUT_MS,
            )
          } catch {
            rawJson = 'error'
          }
          if (!isCurrent()) return
          duplicate = findDuplicate(item, lexical)
          if (
            duplicate === undefined &&
            localModelRef.current.enabled &&
            localModelRef.current.status.installed
          ) {
            const fallback = rawJson === null ? null : applyReceiptFallback(rawJson, input, lexical)
            const base = lexical.observation
            const observation = fallback?.status === 'review' ? fallback.observation : undefined
            if (
              fallback?.status === 'review' &&
              fallback.draft !== undefined &&
              observation !== undefined &&
              observation.currency === 'COP' &&
              !isFutureDate(observation.occurredAtISO, input.todayISO) &&
              (lexical.reason !== 'merchant_missing' || observation.merchant !== undefined) &&
              (base === undefined || base.currency === 'COP') &&
              ((base?.kind !== 'card_payment' && base?.kind !== 'transfer_out') ||
                base.kind === observation.kind)
            ) {
              analysis = fallback
              duplicate = findDuplicate(item, fallback)
              if (duplicate === undefined && rawJson !== null) {
                rememberModelReview(fallback, {
                  task: 'RECEIPT',
                  lexicalIntent: lexical.reason,
                  modelOutput: rawJson,
                })
              }
            } else {
              try {
                model.recordMiss({
                  task: 'RECEIPT',
                  text,
                  lexicalIntent: lexical.reason,
                  modelOutput: rawJson ?? 'null',
                  todayISO: input.todayISO,
                })
              } catch {
                // A collector write failure must not retry OCR or discard its result.
              }
            }
          }
        }

        if (duplicate !== undefined) {
          analysis = duplicateAnalysis(analysis)
        }

        if (
          duplicate === undefined &&
          settingsRef.current.autoRegister &&
          analysis.status === 'accepted' &&
          analysis.confidence >= AUTO_REGISTER_CONFIDENCE
        ) {
          const observation = analysis.observation
          const affectsCash = observation.occurredAtISO >= anchorDateRef.current
          const outcome = confirmDraftRef.current(analysis.draft, { affectsCash })
          if (outcome.ok) {
            recordReceiptMovement(item.id, analysis)
            patchItem(item.id, {
              status: 'registered',
              analysis,
              ocrText: undefined,
              ocrDurationMs: duration,
              registration: registrationFromReceipt(outcome.receipt),
              processedAtISO: new Date().toISOString(),
              resolvedAtISO: new Date().toISOString(),
              error: undefined,
            })
            return
          }
          patchItem(item.id, {
            status: 'review',
            analysis,
            ocrText: text,
            ocrDurationMs: duration,
            processedAtISO: new Date().toISOString(),
            error: outcome.error,
            duplicateOf: duplicate,
          })
          return
        }

        patchItem(item.id, {
          status: 'review',
          analysis,
          ocrText: text,
          ocrDurationMs: duration,
          processedAtISO: new Date().toISOString(),
          error: undefined,
          duplicateOf: duplicate,
        })
      } catch (error) {
        if (!isCurrent()) return
        const attempts = item.attempts + 1
        if (attempts < 3) {
          patchItem(item.id, {
            status: 'queued',
            attempts,
            error: describeProcessingError(error),
          })
          await delay(500)
          return
        }
        patchItem(item.id, {
          status: 'failed',
          attempts,
          error: describeProcessingError(error),
        })
      }
    },
    [findDuplicate, patchItem, scanner],
  )

  const processQueue = useCallback(async () => {
    if (!mountedRef.current || !loaded || processingRef.current) return
    // A crash or a rejected persist can leave an item stuck in "processing".
    // If no worker is active, requeue it instead of waiting for a restart.
    const stale = itemsRef.current.filter((item) => item.status === 'processing')
    if (stale.length > 0) {
      const staleIds = new Set(stale.map((item) => item.id))
      persist(
        itemsRef.current.map((item) =>
          staleIds.has(item.id) ? { ...item, status: 'queued' as const, error: undefined } : item,
        ),
        settingsRef.current,
      )
      return
    }
    processingRef.current = true
    try {
      while (mountedRef.current) {
        const next = nextQueuedReceipt(itemsRef.current)
        if (next === undefined) break
        await processItem(next)
      }
    } finally {
      processingRef.current = false
    }
  }, [loaded, persist, processItem])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a newly persisted item must wake the queue.
  useEffect(() => {
    if (!loaded) return
    void processQueue()
  }, [loaded, items, processQueue])

  // The native picker can pause JS while an item is queued. The watchdog
  // restarts the queue on return without needing a native resume callback.
  // It is armed only while receipts are actually queued/processing.
  const hasProcessingReceipts = items.some(
    (item) => item.status === 'queued' || item.status === 'processing',
  )
  useEffect(() => {
    if (!loaded || !hasProcessingReceipts) return
    const timer = setInterval(() => {
      void processQueue()
    }, QUEUE_WATCHDOG_MS)
    return () => clearInterval(timer)
  }, [hasProcessingReceipts, loaded, processQueue])

  const addSession = useCallback(
    (
      session: ScanSession,
      options?: { combine?: boolean; holdForDestination?: boolean },
    ): ReceiptAddSummary => {
      if (session.cancelled || session.pages.length === 0) {
        return { added: [], duplicates: 0 }
      }

      const combine = options?.combine ?? session.source === 'document_scanner'
      const createdAtISO = new Date().toISOString()
      const existingHashes = new Set(
        itemsRef.current
          .filter((item) => item.status !== 'ignored')
          .map((item) => item.contentHash),
      )
      const added: string[] = []
      let duplicates = 0
      let next = itemsRef.current

      const groups = combine ? [session.pages] : session.pages.map((page) => [page])

      for (const group of groups) {
        const hash = group.map((page) => page.contentHash).join('|')
        if (existingHashes.has(hash)) {
          duplicates += 1
          for (const page of group) {
            void scanner.deleteFile(page.fileName).catch(() => {
              // Duplicate cleanup is best-effort.
            })
          }
          continue
        }
        const id = `receipt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        const item: ReceiptItem = {
          id,
          createdAtISO,
          source:
            session.source === 'document_scanner' ||
            session.source === 'photo_picker' ||
            session.source === 'camera' ||
            session.source === 'clipboard' ||
            session.source === 'share'
              ? session.source
              : 'photo_picker',
          pageFileNames: group.map((page) => page.fileName),
          thumbnailFileNames: group.map((page) => page.thumbnailFileName),
          contentHash: hash,
          status: 'queued',
          combined: combine,
          attempts: 0,
          ...(options?.holdForDestination === true ? { awaitingDestination: true } : {}),
        }
        existingHashes.add(hash)
        next = [item, ...next]
        added.push(id)
      }

      if (added.length > 0 || duplicates > 0) {
        persist(next, settingsRef.current)
      }
      return { added, duplicates }
    },
    [persist, scanner],
  )

  const supportsCamera = useMemo(() => {
    try {
      return scanner.isDocumentScannerSupported()
    } catch {
      return false
    }
  }, [scanner])

  const scanDocument = useCallback(
    async (maxPages: number) => addSession(await scanner.scanDocument(maxPages), { combine: true }),
    [addSession, scanner],
  )

  const pickImages = useCallback(
    async (maxImages: number) =>
      addSession(await scanner.pickImages(maxImages), { combine: false }),
    [addSession, scanner],
  )

  const takePhoto = useCallback(
    async () => addSession(await scanner.takePhoto(), { combine: true }),
    [addSession, scanner],
  )

  const pasteImage = useCallback(
    async () => addSession(await scanner.readClipboardImage(), { combine: false }),
    [addSession, scanner],
  )

  /**
   * Drains images the system share sheet handed to the native module. They keep
   * running through the normal OCR path, and each shared image becomes its own
   * receipt instead of being merged into one multi-page capture.
   */
  const importSharedImages = useCallback(
    async (options?: { holdForDestination?: boolean }): Promise<ReceiptAddSummary> => {
      if (!loaded) return { added: [], duplicates: 0 }
      try {
        const result = await scanner.takeSharedImages()
        if (result.pages.length === 0) {
          return { added: [], duplicates: 0, error: result.error || undefined }
        }
        // Only a single shared image can become one vehicle document; batches
        // keep the regular receipt flow untouched.
        const hold = options?.holdForDestination === true && result.pages.length === 1
        const summary = addSession(
          { cancelled: false, source: 'share', pages: result.pages },
          { combine: false, holdForDestination: hold },
        )
        return {
          ...summary,
          error: result.error || undefined,
          destination: result.destination || undefined,
          ...(hold && summary.added.length === 1 ? { heldItemId: summary.added[0] } : {}),
        }
      } catch {
        return { added: [], duplicates: 0, error: 'No se pudo importar la imagen compartida.' }
      }
    },
    [addSession, loaded, scanner],
  )

  const confirm = useCallback(
    (
      id: string,
      draft: MovementDraft,
      options?: {
        affectsCash?: boolean
        cardPurchase?: {
          debtId: string
          installmentsTotal: number
          interestFree?: boolean
        }
        cardPayment?: {
          debtId: string
        }
      },
    ): ReceiptConfirmResult => {
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (item === undefined || !isOpenReceipt(item)) {
        return { ok: false, error: 'Este comprobante ya no está pendiente.' }
      }
      const missing = validateDraft(draft)
      if (missing.length > 0) {
        return { ok: false, error: 'Falta completar el movimiento.' }
      }

      const observation = observationForAnalysis(item.analysis)
      const affectsCash =
        options?.affectsCash ??
        (draft.startDateISO ?? observation?.occurredAtISO ?? todayRef.current) >=
          anchorDateRef.current
      const outcome =
        options?.cardPayment !== undefined
          ? confirmCardPayment(
              options.cardPayment.debtId,
              draft.amount ?? observation?.amount ?? 0,
              affectsCash,
            )
          : options?.cardPurchase !== undefined
            ? confirmCardPurchase(
                options.cardPurchase.debtId,
                draft,
                options.cardPurchase.installmentsTotal,
                options.cardPurchase.interestFree,
              )
            : confirmDraft(draft, { affectsCash })
      if (!outcome.ok) {
        patchItem(id, { error: outcome.error ?? 'No se pudo registrar el movimiento.' })
        return outcome
      }

      const persistedAnalysis = withConfirmedDraft(item.analysis, draft, todayRef.current)
      recordReceiptMovement(id, persistedAnalysis, draft)
      patchItem(id, {
        status: 'registered',
        analysis: persistedAnalysis,
        ocrText: undefined,
        registration: registrationFromReceipt(outcome.receipt),
        resolvedAtISO: new Date().toISOString(),
        duplicateOf: undefined,
        error: undefined,
      })
      if (item.analysis?.status === 'review' && item.analysis.draft && !item.duplicateOf) {
        finishModelReview(item.analysis, item.ocrText, todayRef.current, localModelRef.current, {
          suggested: item.analysis.draft,
          confirmed: draft,
        })
      }
      return outcome
    },
    [confirmCardPayment, confirmCardPurchase, confirmDraft, patchItem],
  )

  const deleteFiles = useCallback(
    (item: ReceiptItem) => {
      for (const fileName of item.pageFileNames) {
        void scanner.deleteFile(fileName).catch(() => {
          // The file may already be gone; no UI action is needed.
        })
      }
    },
    [scanner],
  )

  const ignore = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (item === undefined) return
      deleteFiles(item)
      patchItem(id, {
        status: 'ignored',
        ocrText: undefined,
        duplicateOf: undefined,
        error: undefined,
        resolvedAtISO: new Date().toISOString(),
      })
      if (isOpenReceipt(item) && !item.duplicateOf) {
        finishModelReview(
          item.analysis,
          item.ocrText,
          todayRef.current,
          localModelRef.current,
          'ignored',
        )
      }
    },
    [deleteFiles, patchItem],
  )

  const undo = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (item === undefined || item.status !== 'registered') return
      const registration = item.registration
      if (registration === undefined) return

      if (
        registration.kind === 'card_purchase' &&
        registration.debtId !== undefined &&
        registration.planId !== undefined
      ) {
        undoReceipt({
          kind: 'card_purchase',
          summary: '',
          debtId: registration.debtId,
          planId: registration.planId,
        })
      } else if (registration.kind === 'card_payment' && registration.debtId !== undefined) {
        undoReceipt({
          kind: 'card_payment',
          summary: '',
          debtId: registration.debtId,
          affectsCash: registration.affectsCash,
        })
      } else if (
        registration.affectsCash &&
        registration.ruleId !== undefined &&
        registration.occurrenceKey !== undefined
      ) {
        undoReceipt({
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
        undoReceipt({
          kind: 'history',
          summary: '',
          ruleId: registration.ruleId,
          occurrenceKey: registration.occurrenceKey,
          effectiveDateISO: registration.effectiveDateISO,
        })
      } else {
        return
      }

      removeRegisteredMovement('receipt', id)
      patchItem(id, {
        status: 'review',
        registration: undefined,
        resolvedAtISO: undefined,
        duplicateOf: undefined,
        error: undefined,
      })
    },
    [patchItem, undoReceipt],
  )

  const retry = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (item === undefined) return
      patchItem(id, {
        status: 'queued',
        attempts: 0,
        duplicateOf: undefined,
        error: undefined,
        processedAtISO: undefined,
      })
    },
    [patchItem],
  )

  const releaseSharedDestination = useCallback(
    (id: string) => {
      patchItem(id, { awaitingDestination: false })
    },
    [patchItem],
  )

  const setAutoRegister = useCallback(
    (enabled: boolean) => {
      persist(itemsRef.current, { ...settingsRef.current, autoRegister: enabled })
    },
    [persist],
  )

  const setImageRetentionDays = useCallback(
    (days: number) => {
      persist(itemsRef.current, {
        ...settingsRef.current,
        imageRetentionDays: Math.min(365, Math.max(1, Math.trunc(days))),
      })
    },
    [persist],
  )

  const clearAll = useCallback(
    (resetSettings = false) => {
      void scanner.clearFiles().catch(() => {
        // Best-effort cleanup; the store is cleared even if a file is locked.
      })
      clearRegisteredMovementsByKind('receipt')
      persist([], resetSettings ? createDefaultReceiptSettings() : settingsRef.current)
    },
    [persist, scanner],
  )

  const imagePath = useCallback(
    (fileName: string) => {
      try {
        return scanner.absolutePath(fileName)
      } catch {
        return ''
      }
    },
    [scanner],
  )

  const openCount = items.filter(isOpenReceipt).length
  const processingCount = items.filter(
    (item) => item.status === 'queued' || item.status === 'processing',
  ).length

  const value = useMemo<ReceiptContextValue>(
    () => ({
      items,
      settings,
      loaded,
      openCount,
      processingCount,
      supportsCamera,
      addSession,
      scanDocument,
      pickImages,
      takePhoto,
      pasteImage,
      importSharedImages,
      confirm,
      ignore,
      undo,
      retry,
      releaseSharedDestination,
      setAutoRegister,
      setImageRetentionDays,
      clearAll,
      imagePath,
    }),
    [
      items,
      settings,
      loaded,
      openCount,
      processingCount,
      supportsCamera,
      addSession,
      scanDocument,
      pickImages,
      takePhoto,
      pasteImage,
      importSharedImages,
      confirm,
      ignore,
      undo,
      retry,
      releaseSharedDestination,
      setAutoRegister,
      setImageRetentionDays,
      clearAll,
      imagePath,
    ],
  )

  return <ReceiptContext.Provider value={value}>{children}</ReceiptContext.Provider>
}

export function useReceipts(): ReceiptContextValue {
  const context = useContext(ReceiptContext)
  if (context === null) {
    throw new Error('useReceipts debe utilizarse dentro de un ReceiptProvider.')
  }
  return context
}
