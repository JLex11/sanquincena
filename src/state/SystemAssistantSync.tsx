import { SystemAssistant } from 'app-systemassistant'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  commandToRuleDraft,
  parseAssistantCommandsJson,
  resolveDebtForCommand,
} from '../domain/assistantBridge/commands'
import { buildAssistantSnapshot } from '../domain/assistantBridge/snapshot'
import { toRuleInput } from '../domain/chat/draft'
import { afterFirstPaint } from './afterFirstPaint'
import {
  useFinancialActions,
  useFinancialState,
  useProjection,
  useStateRevision,
  useTodayISO,
} from './financialSelectors'
import { recordRegisteredMovement } from './movementRegistry'
import { useActiveProfileId } from './ProfileStore'

/**
 * Bridges the FinancialStore with the native SystemAssistant module:
 * - Publishes a lightweight Read-Model snapshot whenever state or date changes.
 * - Drains commands queued by Android Jetpack AppFunctions or iOS App Intents
 *   on mount, on live enqueue callbacks, and on app resume.
 */
export function SystemAssistantSync() {
  const activeProfile = useActiveProfileId()
  const state = useFinancialState()
  const projection = useProjection()
  const todayISO = useTodayISO()
  const stateRevision = useStateRevision()
  const { upsertRule, registerPaidRule, payDebtInstallment, recordExtraDebtPayment } =
    useFinancialActions()

  const assistant = useMemo(() => new SystemAssistant(), [])
  const supported = useMemo(() => assistant.isSupported(), [assistant])

  const stateRef = useRef(state)
  stateRef.current = state
  const todayRef = useRef(todayISO)
  todayRef.current = todayISO
  const actionsRef = useRef({
    upsertRule,
    registerPaidRule,
    payDebtInstallment,
    recordExtraDebtPayment,
  })
  actionsRef.current = {
    upsertRule,
    registerPaidRule,
    payDebtInstallment,
    recordExtraDebtPayment,
  }

  const drain = useCallback(() => {
    if (activeProfile !== 'personal') return
    if (!supported || !stateRef.current.initialized) return
    try {
      const raw = assistant.takePendingCommandsJson()
      const commands = parseAssistantCommandsJson(raw, todayRef.current)
      if (commands.length === 0) return

      for (const command of commands) {
        if (command.type === 'register_movement') {
          const draft = commandToRuleDraft(command)
          const input = toRuleInput(draft, todayRef.current)
          if (command.affectBalance) {
            if (!actionsRef.current.registerPaidRule(input, true).ok) continue
          } else actionsRef.current.upsertRule(input)
          recordRegisteredMovement({
            amount: command.kind === 'income' ? command.amount : -command.amount,
            occurredAtISO: command.dateISO,
            partyKey: command.title,
            sourceKind: 'assistant',
            sourceId: command.id,
          })
        } else if (command.type === 'register_debt_payment') {
          const debt = resolveDebtForCommand(stateRef.current.debts, command)
          if (!debt) continue
          if (command.mode === 'extra' && command.amount !== undefined) {
            const extra = actionsRef.current.recordExtraDebtPayment(debt.id, command.amount, {
              dateISO: command.dateISO,
              deductFromOperating: command.deductFromOperating,
            })
            if (extra) {
              recordRegisteredMovement({
                amount: -command.amount,
                occurredAtISO: command.dateISO,
                partyKey: debt.name,
                sourceKind: 'assistant',
                sourceId: command.id,
              })
            }
          } else {
            const result = actionsRef.current.payDebtInstallment(
              debt.id,
              undefined,
              command.deductFromOperating,
              command.amount,
            )
            if (result.ok) {
              const paidAmount = command.amount ?? debt.monthlyPayment
              if (paidAmount > 0) {
                recordRegisteredMovement({
                  amount: -paidAmount,
                  occurredAtISO: command.dateISO,
                  partyKey: debt.name,
                  sourceKind: 'assistant',
                  sourceId: command.id,
                })
              }
            }
          }
        }
      }
    } catch {
      // Keep the app alive; valid commands remain unaffected.
    }
  }, [activeProfile, assistant, supported])

  useEffect(() => {
    if (activeProfile !== 'personal') return
    if (!supported) return
    assistant.setOnCommandsEnqueued(drain)
    assistant.setOnAppResumed(drain)
    return () => {
      assistant.clearOnCommandsEnqueued()
      assistant.clearOnAppResumed()
    }
  }, [activeProfile, assistant, drain, supported])

  const initialized = state.initialized
  const drainedOnce = useRef(false)
  useEffect(() => {
    if (activeProfile !== 'personal') return
    if (!supported || !initialized) return
    if (drainedOnce.current) {
      drain()
      return
    }
    return afterFirstPaint(() => {
      drainedOnce.current = true
      drain()
    })
  }, [activeProfile, drain, initialized, supported])

  const publishedOnce = useRef(false)
  const lastPublishedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (activeProfile !== 'personal') return
    if (!supported || !initialized) return
    // Touch stateRevision so Biome/React keep it as the explicit change signal.
    if (stateRevision < 0) return
    const publish = () => {
      try {
        const snapshot = buildAssistantSnapshot(state, projection, todayISO)
        // Dedupe by content excluding generatedAtISO: commits that leave the
        // read model untouched must not re-cross the bridge.
        const key = JSON.stringify({ ...snapshot, generatedAtISO: '' })
        if (key === lastPublishedKeyRef.current) return
        assistant.publishSnapshotJson(JSON.stringify(snapshot))
        lastPublishedKeyRef.current = key
      } catch {
        // Snapshot publishing is best-effort and must never break UI rendering.
      }
    }
    if (publishedOnce.current) {
      publish()
      return
    }
    // The native read model is not needed to paint the first screen.
    return afterFirstPaint(() => {
      publishedOnce.current = true
      publish()
    })
  }, [activeProfile, assistant, initialized, projection, state, stateRevision, supported, todayISO])

  return null
}
