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
import {
  createDefaultInboxSettings,
  createInboxItem,
  findInboxDuplicate,
  INBOX_SCHEMA_VERSION,
  type InboxItem,
  type InboxRegistration,
  type InboxSettings,
  isOpenInboxItem,
  mergeInboxItems,
  pruneInboxItems,
} from '../domain/inbox/inboxItem'
import { analyzeMessage } from '../domain/inbox/pipeline'
import type { MessageEnvelope } from '../domain/inbox/types'
import { loadInboxDocument, saveInboxDocument } from '../storage/inboxRepository'
import { createMMKVStore, type SyncKeyValueStore } from '../storage/kv'
import { useFinancialStore } from './FinancialStore'
import { type InboxConfirmResult, type InboxReceipt, useInboxActions } from './inboxActions'

export interface IngestSummary {
  added: number
  merged: number
  duplicates: number
  rejected: number
}

export interface InboxContextValue {
  items: InboxItem[]
  settings: InboxSettings
  loaded: boolean
  pendingCount: number
  ingestEnvelopes: (envelopes: readonly MessageEnvelope[]) => IngestSummary
  confirm: (itemId: string, options?: { affectsCash?: boolean }) => InboxConfirmResult
  ignore: (itemId: string) => void
  undo: (itemId: string) => void
  setCaptureEnabled: (enabled: boolean) => void
  setAllowedPackages: (packages: readonly string[]) => void
}

const InboxContext = createContext<InboxContextValue | null>(null)

export interface InboxProviderProps {
  children: ReactNode
  store?: SyncKeyValueStore
}

function registrationFromReceipt(receipt: InboxReceipt | undefined): InboxRegistration | undefined {
  if (receipt === undefined) return undefined
  if (receipt.kind === 'history') {
    return {
      ruleId: receipt.ruleId,
      occurrenceKey: receipt.occurrenceKey,
      effectiveDateISO: receipt.effectiveDateISO,
      affectsCash: false,
    }
  }

  const undo = receipt.chat.undo
  if (undo.kind === 'register_and_pay') {
    return { ruleId: undo.ruleId, occurrenceKey: undo.occurrenceKey, affectsCash: true }
  }
  if (undo.kind === 'delete_rule') {
    return { ruleId: undo.ruleId, affectsCash: true }
  }
  if (undo.kind === 'unpay_occurrence') {
    return { occurrenceKey: undo.occurrenceKey, affectsCash: true }
  }
  return { affectsCash: true }
}

export function InboxProvider({ children, store: propStore }: InboxProviderProps) {
  const { state, todayISO } = useFinancialStore()
  const { confirm: confirmDraft, undo: undoReceipt } = useInboxActions()

  const storeRef = useRef<SyncKeyValueStore | null>(null)
  if (storeRef.current === null) {
    storeRef.current = propStore ?? createMMKVStore('sanquincena.inbox')
  }

  const [items, setItems] = useState<InboxItem[]>([])
  const [settings, setSettings] = useState<InboxSettings>(createDefaultInboxSettings)
  const [loaded, setLoaded] = useState(false)
  const itemsRef = useRef<InboxItem[]>(items)
  const settingsRef = useRef<InboxSettings>(settings)
  itemsRef.current = items
  settingsRef.current = settings

  useEffect(() => {
    const loadedDocument = loadInboxDocument(storeRef.current!)
    setItems(loadedDocument.items)
    setSettings(loadedDocument.settings)
    setLoaded(true)
  }, [])

  const persist = useCallback((nextItems: InboxItem[], nextSettings: InboxSettings) => {
    const pruned = pruneInboxItems(nextItems, new Date().toISOString())
    saveInboxDocument(storeRef.current!, {
      schemaVersion: INBOX_SCHEMA_VERSION,
      items: pruned,
      settings: nextSettings,
    })
    itemsRef.current = pruned
    settingsRef.current = nextSettings
    setItems(pruned)
    setSettings(nextSettings)
  }, [])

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
    (itemId: string, options?: { affectsCash?: boolean }): InboxConfirmResult => {
      const item = itemsRef.current.find((entry) => entry.id === itemId)
      if (item === undefined || !isOpenInboxItem(item)) {
        return { ok: false, error: 'Este mensaje ya no está pendiente.' }
      }

      const result = item.result
      const draft =
        result.status === 'accepted'
          ? result.draft
          : result.status === 'review'
            ? result.draft
            : undefined
      if (draft === undefined) {
        return { ok: false, error: 'Este mensaje necesita revisión antes de registrarse.' }
      }

      const observation =
        result.status === 'accepted'
          ? result.observation
          : result.status === 'review'
            ? result.observation
            : undefined
      const affectsCash =
        options?.affectsCash ??
        (observation !== undefined ? observation.occurredAtISO >= state.anchorDateISO : true)

      const outcome = confirmDraft(draft, { affectsCash })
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
      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: 'registered',
                registration,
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
    [confirmDraft, persist, state.anchorDateISO],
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

      persist(
        itemsRef.current.map((entry) =>
          entry.id === itemId
            ? {
                ...entry,
                status: entry.result.status === 'accepted' ? 'pending' : 'review',
                registration: undefined,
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

  const pendingCount = items.filter(isOpenInboxItem).length

  const value = useMemo<InboxContextValue>(
    () => ({
      items,
      settings,
      loaded,
      pendingCount,
      ingestEnvelopes,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
    }),
    [
      items,
      settings,
      loaded,
      pendingCount,
      ingestEnvelopes,
      confirm,
      ignore,
      undo,
      setCaptureEnabled,
      setAllowedPackages,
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
