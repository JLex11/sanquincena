import { MessageInbox } from 'app-messageinbox'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { inboxPromptEligibility, resolveInboxAction } from '../domain/inbox/actionable'
import { bankMatches } from '../domain/inbox/bankResolution'
import type { InboxItem } from '../domain/inbox/inboxItem'
import { buildInboxPromptBatch } from '../domain/inbox/prompt'
import type { MessageEnvelope, TransactionObservation } from '../domain/inbox/types'
import { afterFirstPaint } from './afterFirstPaint'
import { availableCollectionLinks } from './availableCollectionLinks'
import { useFinancialActions, useFinancialState, useTodayISO } from './financialSelectors'
import { useInbox } from './InboxStore'
import { rememberedParty } from './transferAssociations'

interface InboxPromptAction {
  itemId: string
  action: 'ignore' | 'register'
}

function isMessageEnvelope(value: unknown): value is MessageEnvelope {
  if (typeof value !== 'object' || value === null) return false
  const envelope = value as Partial<MessageEnvelope>
  return (
    typeof envelope.id === 'string' &&
    (envelope.source === 'notification' || envelope.source === 'paste') &&
    typeof envelope.body === 'string' &&
    envelope.body.trim() !== '' &&
    typeof envelope.receivedAtISO === 'string'
  )
}

function parseEnvelopes(raw: string): MessageEnvelope[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isMessageEnvelope)
  } catch {
    return []
  }
}

/** Actions the confirmation sheet already queued for this runtime. */
function parsePromptActions(raw: string): InboxPromptAction[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((value): value is InboxPromptAction => {
      if (typeof value !== 'object' || value === null) return false
      const entry = value as Partial<InboxPromptAction>
      return (
        typeof entry.itemId === 'string' &&
        (entry.action === 'ignore' || entry.action === 'register')
      )
    })
  } catch {
    return []
  }
}

/**
 * Bridges the native notification listener with the inbox store: pushes the
 * capture settings, drains the native queue on mount/resume, ingests new
 * messages while the JS runtime is alive, and publishes the confirmation
 * prompts the sheet later resolves.
 */
export function MessageInboxSync() {
  const { settings, loaded, items, ingestEnvelopes, reloadFromStorage, confirm, ignore } =
    useInbox()
  const financialState = useFinancialState()
  const { currentFinancialState, reloadFromStorage: reloadFinancialFromStorage } =
    useFinancialActions()
  const todayISO = useTodayISO()
  const inbox = useMemo(() => new MessageInbox(), [])
  const supported = useMemo(() => inbox.isSupported(), [inbox])

  const ingestRef = useRef(ingestEnvelopes)
  ingestRef.current = ingestEnvelopes
  const reloadRef = useRef(reloadFromStorage)
  reloadRef.current = reloadFromStorage
  const reloadFinancialRef = useRef(reloadFinancialFromStorage)
  reloadFinancialRef.current = reloadFinancialFromStorage
  const confirmRef = useRef(confirm)
  confirmRef.current = confirm
  const ignoreRef = useRef(ignore)
  ignoreRef.current = ignore
  const loadedRef = useRef(loaded)
  loadedRef.current = loaded
  const itemsRef = useRef(items)
  itemsRef.current = items
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  /**
   * Prompts this runtime posted and has not resolved yet, kept only so a
   * resolved item can cancel its notification. The grouped summary is rebuilt
   * by the native registry, never from this map.
   */
  const publishedItemsRef = useRef<Map<string, InboxItem>>(new Map())
  /**
   * Actions whose item is not visible yet (the sheet wrote the shared document
   * and the reload lands on the next render); retried when `items` changes.
   */
  const pendingActionsRef = useRef<InboxPromptAction[]>([])

  const actionContext = useCallback(() => {
    const current = currentFinancialState()
    return {
      debts: current.debts,
      capture: { state: current, todayISO },
      pockets: current.pockets,
      receivables: current.receivables,
      hasBankMatch: (obs: TransactionObservation) =>
        !!rememberedParty(current, obs) || bankMatches(current, obs).length > 0,
      hasRecordedCollection: (amount: number, date: string) =>
        availableCollectionLinks(current, amount, date).length > 0,
      anchorDateISO: current.anchorDateISO,
    }
  }, [currentFinancialState, todayISO])

  const publishPrompts = useCallback(
    (candidates: readonly InboxItem[]) => {
      if (!supported) return
      const current = settingsRef.current
      const published = publishedItemsRef.current
      if (!current.captureEnabled || !current.promptOnCapture) {
        published.clear()
        return
      }
      // The map remembers what this runtime asked for, only to cancel it when
      // the item resolves. Publishing sends just the new batch: the native
      // registry already aggregates the group summary, and a post the native
      // side dropped (app on screen) must never resurface later.
      for (const candidate of candidates) {
        if (candidate.status === 'pending') published.set(candidate.id, candidate)
      }
      for (const itemId of [...published.keys()]) {
        const newest = itemsRef.current.find((entry) => entry.id === itemId)
        if (newest !== undefined && newest.status !== 'pending') published.delete(itemId)
      }
      if (candidates.length === 0) return
      // The sheet can resolve a movement while this batch is being prepared.
      // Never publish one the store already knows is no longer pending; ids it
      // has not rendered yet are kept (the ingest sets them in the same tick).
      const resolvedIds = new Set(
        itemsRef.current.filter((entry) => entry.status !== 'pending').map((entry) => entry.id),
      )
      const sources = candidates
        .filter((candidate) => published.has(candidate.id) && !resolvedIds.has(candidate.id))
        .map((item) => ({ item, view: resolveInboxAction(item, actionContext()) }))
      if (sources.length === 0) return
      try {
        const batch = buildInboxPromptBatch(sources)
        if (batch !== null) {
          inbox.publishInboxPrompts(JSON.stringify(batch.prompts), JSON.stringify(batch.summary))
        }
        // A candidate can stop being eligible (foreign currency, unmatched
        // card): forget it so a later cancel never chases a phantom prompt.
        const eligible = new Set(batch?.prompts.map((prompt) => prompt.itemId) ?? [])
        for (const candidate of candidates) {
          if (!eligible.has(candidate.id)) published.delete(candidate.id)
        }
      } catch {
        // A native build without the prompt API must never break capture.
      }
    },
    [actionContext, inbox, supported],
  )

  const processPendingActions = useCallback(() => {
    if (!supported || !loadedRef.current) return
    const pending = pendingActionsRef.current
    if (pending.length === 0) return
    const remaining: InboxPromptAction[] = []
    for (const entry of pending) {
      const item = itemsRef.current.find((candidate) => candidate.id === entry.itemId)
      if (item === undefined) {
        // The shared document (or the re-render that mirrors it) has not
        // caught up yet; retry when `items` changes.
        remaining.push(entry)
        continue
      }
      // confirm/ignore are already idempotent for resolved items.
      if (item.status !== 'pending') continue
      if (entry.action === 'ignore') {
        ignoreRef.current(entry.itemId)
        continue
      }
      const view = resolveInboxAction(item, actionContext())
      if (view.plan === null || !inboxPromptEligibility(item, view).eligible) continue
      confirmRef.current(entry.itemId, {
        ...view.plan,
        displayedResult: item.result,
        quickPrompt: true,
      })
    }
    // Bounded so stale ids can never grow without limit.
    pendingActionsRef.current = remaining.slice(-20)
  }, [actionContext, supported])

  const drainPromptActions = useCallback(() => {
    if (!supported || !loadedRef.current) return
    try {
      const actions = parsePromptActions(inbox.takeInboxPromptActions())
      if (actions.length > 0) {
        pendingActionsRef.current = [...pendingActionsRef.current, ...actions].slice(-20)
      }
    } catch {
      return
    }
    processPendingActions()
  }, [inbox, processPendingActions, supported])

  const drain = useCallback(() => {
    // A native callback can fire before the store finishes loading. Keep the
    // queue intact and let the loaded effect drain it once.
    if (!supported || !loadedRef.current) return
    try {
      // The confirmation sheet and quick-add write the shared documents from
      // separate processes; read their changes before merging or checking dupes.
      reloadFinancialRef.current()
      reloadRef.current()
      drainPromptActions()
      if (!inbox.hasNotificationAccess() && !inbox.hasSmsPermission()) return
      const envelopes = parseEnvelopes(inbox.takeCapturedMessages())
      if (envelopes.length === 0) return
      const summary = ingestRef.current(envelopes)
      publishPrompts(summary.promptCandidates)
    } catch {
      // Keep the app alive; the native queue is retried on the next signal.
    }
  }, [drainPromptActions, inbox, publishPrompts, supported])

  const allowedPackagesJson = JSON.stringify(settings.allowedPackages)

  useEffect(() => {
    if (!supported || !loaded) return
    inbox.setCaptureEnabled(settings.captureEnabled)
    inbox.setAllowedPackagesJson(allowedPackagesJson)
    inbox.setSmsCaptureEnabled(settings.smsCaptureEnabled)
  }, [
    allowedPackagesJson,
    inbox,
    loaded,
    settings.captureEnabled,
    settings.smsCaptureEnabled,
    supported,
  ])

  const handleAppResumed = useCallback(() => {
    // Opening the app cancels every prompt natively; forget them so a later
    // capture starts a fresh group instead of resurrecting old lines.
    publishedItemsRef.current.clear()
    drain()
  }, [drain])

  useEffect(() => {
    if (!supported) return
    inbox.setOnMessagesCaptured(drain)
    inbox.setOnAppResumed(handleAppResumed)
    return () => {
      inbox.clearOnMessagesCaptured()
      inbox.clearOnAppResumed()
    }
  }, [drain, handleAppResumed, inbox, supported])

  useEffect(() => {
    if (!supported) return
    try {
      inbox.setOnInboxPromptActions(drainPromptActions)
    } catch {
      // A native build without the prompt API keeps working without prompts.
      return
    }
    return () => {
      try {
        inbox.clearOnInboxPromptActions()
      } catch {
        // Same older build: nothing was registered.
      }
    }
  }, [drainPromptActions, inbox, supported])

  // Cancel prompts whose item stopped being pending (registered, ignored or
  // duplicated) or disappeared after a merge/prune. Native also rebuilds the
  // grouped summary from its own registry, so the count never goes stale.
  // biome-ignore lint/correctness/useExhaustiveDependencies: financial state changes can make a previously posted prompt ineligible
  useEffect(() => {
    if (!supported) return
    const published = publishedItemsRef.current
    if (published.size === 0) return
    const pendingIds = new Set(
      items
        .filter(
          (item) =>
            item.status === 'pending' &&
            inboxPromptEligibility(item, resolveInboxAction(item, actionContext())).eligible,
        )
        .map((item) => item.id),
    )
    const stale = [...published.keys()].filter((itemId) => !pendingIds.has(itemId))
    if (stale.length === 0) return
    for (const itemId of stale) published.delete(itemId)
    try {
      // Native owns the posted registry and rebuilds the grouped header with
      // the remaining lines (or removes it), so this is the only writer.
      inbox.cancelInboxPrompts(JSON.stringify(stale))
    } catch {
      // The prompt API is optional; never take the app down for it.
    }
  }, [actionContext, financialState, inbox, items, supported])

  // Actions that arrived before the reloaded items were rendered.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new items array is the trigger; processPendingActions reads the refs
  useEffect(() => {
    processPendingActions()
  }, [items, processPendingActions])

  const drainedOnceRef = useRef(false)
  useEffect(() => {
    if (!supported || !loaded) return
    if (drainedOnceRef.current) {
      drain()
      return
    }
    // Defer the startup drain until after the first paint; live callbacks
    // above still drain immediately when new messages arrive.
    return afterFirstPaint(() => {
      drainedOnceRef.current = true
      drain()
    })
  }, [drain, loaded, supported])

  return null
}
