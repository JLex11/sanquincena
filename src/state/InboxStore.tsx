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
import { formatCOP, formatSpanishDate } from '../domain/format'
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
import { analyzeMessage } from '../domain/inbox/pipeline'
import type { MessageEnvelope } from '../domain/inbox/types'
import { loadInboxDocument, saveInboxDocument } from '../storage/inboxRepository'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { useAnchorDateISO, useTodayISO } from './financialSelectors'
import { type InboxConfirmResult, registrationFromReceipt, useInboxActions } from './inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from './movementRegistry'

export interface IngestSummary {
  added: number
  merged: number
  duplicates: number
  rejected: number
}

export interface InboxConfirmOptions {
  affectsCash?: boolean
  /**
   * Pocket resolved by the UI from the message's account ending
   * (`matchPocketForObservation`); overrides the draft's default pocket for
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
}

export interface InboxContextValue {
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
  ingestEnvelopes: (envelopes: readonly MessageEnvelope[]) => IngestSummary
  confirm: (itemId: string, options?: InboxConfirmOptions) => InboxConfirmResult
  ignore: (itemId: string) => void
  undo: (itemId: string) => void
  setCaptureEnabled: (enabled: boolean) => void
  setAllowedPackages: (packages: readonly string[]) => void
  setSmsCaptureEnabled: (enabled: boolean) => void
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
  const anchorDateISO = useAnchorDateISO()
  const {
    confirm: confirmDraft,
    confirmCardPurchase,
    confirmCardPayment,
    undo: undoReceipt,
  } = useInboxActions()

  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore('sanquincena.inbox')
  }

  const [items, setItems] = useState<InboxItem[]>([])
  const [settings, setSettings] = useState<InboxSettings>(createDefaultInboxSettings)
  const [loaded, setLoaded] = useState(false)
  const [lastSeenAtISO, setLastSeenAtISO] = useState<string | undefined>(undefined)
  const itemsRef = useRef<InboxItem[]>(items)
  const settingsRef = useRef<InboxSettings>(settings)
  const lastSeenRef = useRef<string | undefined>(lastSeenAtISO)
  itemsRef.current = items
  settingsRef.current = settings
  lastSeenRef.current = lastSeenAtISO

  useEffect(() => {
    const loadedDocument = loadInboxDocument(storeRef.current!)
    setItems(loadedDocument.items)
    setSettings(loadedDocument.settings)
    setLastSeenAtISO(loadedDocument.lastSeenAtISO)
    setLoaded(true)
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

  const ingestEnvelopes = useCallback(
    (envelopes: readonly MessageEnvelope[]): IngestSummary => {
      const summary: IngestSummary = { added: 0, merged: 0, duplicates: 0, rejected: 0 }
      const createdAtISO = new Date().toISOString()
      let next = itemsRef.current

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
            next = next.map((item) =>
              item.id === duplicate.item.id ? mergeInboxItems(item, candidate) : item,
            )
            summary.merged += 1
          } else {
            summary.duplicates += 1
          }
          continue
        }

        next = [candidate, ...next]
        summary.added += 1
      }

      if (summary.added > 0 || summary.merged > 0) {
        persist(next, settingsRef.current)
      }
      return summary
    },
    [persist, todayISO],
  )

  const confirm = useCallback(
    (itemId: string, options?: InboxConfirmOptions): InboxConfirmResult => {
      const item = itemsRef.current.find((entry) => entry.id === itemId)
      if (item === undefined || !isOpenInboxItem(item)) {
        return { ok: false, error: 'Este mensaje ya no está pendiente.' }
      }

      const details = movementDetailsFor(item)
      const result = item.result
      const observation =
        result.status === 'accepted'
          ? result.observation
          : result.status === 'review'
            ? result.observation
            : undefined
      const draft =
        result.status === 'accepted'
          ? result.draft
          : result.status === 'review'
            ? result.draft
            : undefined
      const isCardPayment = options?.cardPayment !== undefined
      if (!isCardPayment && draft === undefined) {
        return { ok: false, error: 'Este mensaje necesita revisión antes de registrarse.' }
      }
      if (isCardPayment && observation === undefined) {
        return { ok: false, error: 'Este mensaje necesita revisión antes de registrarse.' }
      }

      const duplicate = findRegisteredDuplicate({
        ...details,
        excludeSource: { kind: 'inbox', id: item.id },
      })
      if (duplicate !== undefined && options?.allowDuplicate !== true) {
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

      const affectsCash =
        options?.affectsCash ??
        (observation !== undefined ? observation.occurredAtISO >= anchorDateISO : true)

      const outcome =
        options?.cardPayment !== undefined && observation !== undefined
          ? confirmCardPayment(options.cardPayment.debtId, observation.amount, affectsCash)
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
      if (details.amount !== undefined && details.occurredAtISO !== undefined) {
        recordRegisteredMovement({
          strongKey: details.strongKey,
          softKey: details.softKey,
          amount: details.amount,
          occurredAtISO: details.occurredAtISO,
          partyKey: details.partyKey,
          sourceKind: 'inbox',
          sourceId: item.id,
        })
      }
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: 'registered',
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
    [confirmCardPayment, confirmCardPurchase, confirmDraft, persist, anchorDateISO],
  )

  const ignore = useCallback(
    (itemId: string) => {
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId && isOpenInboxItem(entry)
            ? {
                ...entry,
                status: 'ignored',
                rawBody: undefined,
                resolvedAtISO: new Date().toISOString(),
                error: undefined,
              }
            : entry,
        ),
        settingsRef.current,
      )
    },
    [persist],
  )

  const undo = useCallback(
    (itemId: string) => {
      const item = itemsRef.current.find((entry) => entry.id === itemId)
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

      removeRegisteredMovement('inbox', itemId)
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: entry.result.status === 'accepted' ? 'pending' : 'review',
                registration: undefined,
                duplicateOf: undefined,
                resolvedAtISO: undefined,
                error: undefined,
              }
            : entry,
        ),
        settingsRef.current,
      )
    },
    [persist, undoReceipt],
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
      ingestEnvelopes,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
      setSmsCaptureEnabled,
    }),
    [
      items,
      settings,
      loaded,
      pendingCount,
      unseenCount,
      latestUnseenItem,
      markInboxSeen,
      ingestEnvelopes,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
      setSmsCaptureEnabled,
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
