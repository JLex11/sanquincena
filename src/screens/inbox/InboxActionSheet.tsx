import type { MessageInbox } from 'app-messageinbox'
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EnteringView } from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { announceAccessibility, useAccessibility } from '../../components/ui/useAccessibility'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import {
  type InboxActionView,
  inboxPromptEligibility,
  resolveInboxAction,
} from '../../domain/inbox/actionable'
import { bankMatches } from '../../domain/inbox/bankResolution'
import { type InboxItem, isOpenInboxItem } from '../../domain/inbox/inboxItem'
import type { Pocket } from '../../domain/types'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import { availableCollectionLinks } from '../../state/availableCollectionLinks'
import { useAnchorDateISO, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useInbox } from '../../state/InboxStore'
import type { InboxReceipt } from '../../state/inboxActions'
import { rememberedParty } from '../../state/transferAssociations'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { installmentsLabel } from './bankCopy'

export interface InboxActionRequest {
  itemId?: string
  action?: 'register' | 'ignore'
}

export interface InboxActionSheetProps {
  control: MessageInbox
  request: InboxActionRequest
}

type SheetOutcome =
  | { kind: 'pending' }
  | { kind: 'success'; view: InboxActionView; receipt?: InboxReceipt }
  | { kind: 'error'; message: string }

const SHEET_MAX_WIDTH = 560
const SUCCESS_AUTO_CLOSE_MS = 5000
const NOOP = () => {}

function shortDateLabel(dateISO: string | undefined): string | undefined {
  if (dateISO === undefined) return undefined
  try {
    return formatSpanishDate(dateISO, 'short')
  } catch {
    return undefined
  }
}

function successAmount(view: InboxActionView): number {
  return Math.abs(view.observation?.amount ?? view.draft?.amount ?? 0)
}

function successDateISO(view: InboxActionView): string | undefined {
  return view.observation?.occurredAtISO ?? view.draft?.startDateISO
}

function successHeadline(view: InboxActionView): string {
  if (view.cardPurchase) return 'Compra a tarjeta registrada'
  if (view.cardPayment) return 'Pago de tarjeta registrado'
  const direction =
    view.observation?.direction ?? (view.draft?.kind === 'income' ? 'income' : 'expense')
  return direction === 'income' ? 'Ingreso registrado' : 'Gasto registrado'
}

function successDetail(
  view: InboxActionView,
  pocket: Pocket | undefined,
): { detail?: string; caption?: string } {
  const amount = successAmount(view)
  const dateLabel = shortDateLabel(successDateISO(view))
  const direction =
    view.observation?.direction ?? (view.draft?.kind === 'income' ? 'income' : 'expense')

  if (view.cardPurchase) {
    const card = view.matchedCard
    const last4 = card?.cardLast4?.trim()
    return {
      detail: `${card?.name ?? 'Tarjeta'}${last4 !== undefined && last4 !== '' ? ` *${last4}` : ''} · ${installmentsLabel(view.installmentsTotal)}`,
      caption: 'El saldo del operativo no cambió',
    }
  }

  if (view.cardPayment) {
    const cardName = view.matchedCard?.name
    return {
      detail: cardName !== undefined ? `${cardName} · Pago aplicado` : 'Pago aplicado a la tarjeta',
      caption: view.affectsCash
        ? 'Se descontó del bolsillo operativo'
        : 'El saldo del operativo no cambió',
    }
  }

  if (view.affectsCash) {
    if (pocket !== undefined) {
      const after = pocket.balance
      const before = direction === 'income' ? after - amount : after + amount
      return {
        detail: `${pocket.name} · Saldo ${formatCOP(before)} → ${formatCOP(after)}`,
      }
    }
    return dateLabel !== undefined ? { detail: dateLabel } : {}
  }

  return {
    detail: dateLabel !== undefined ? `Tu saldo no cambió · ${dateLabel}` : 'Tu saldo no cambió',
  }
}

function pocketForView(view: InboxActionView, pockets: readonly Pocket[]): Pocket | undefined {
  const pocketId = view.plan?.pocketId ?? view.draft?.pocketId
  if (pocketId === undefined) return undefined
  return pockets.find((pocket) => pocket.id === pocketId)
}

export function InboxActionSheet({ control, request }: InboxActionSheetProps) {
  const { confirm, ignore, items, loaded, undo } = useInbox()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const anchorDateISO = useAnchorDateISO()
  const { colors, fonts, motion, radii, spacing, typography } = useTheme()
  const insets = useSafeAreaInsets()
  const { adaptive, headerMode } = useAdaptiveLayout()

  const [outcome, setOutcome] = useState<SheetOutcome>({ kind: 'pending' })
  const [scrimTap] = useState(() => new TapGestureRecognizer())
  const scrimRecognizers = useMemo(() => [scrimTap], [scrimTap])
  const cardRef = useRef<ViewRef | null>(null)
  const scrimRef = useRef<ViewRef | null>(null)
  const checkRef = useRef<ViewRef | null>(null)
  const errorIconRef = useRef<ViewRef | null>(null)
  const countdownRef = useRef<ViewRef | null>(null)
  const startedRef = useRef(false)
  const autoCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const itemId = request.itemId

  useEffect(() => {
    if (outcome.kind === 'pending') return
    announceAccessibility(
      cardRef.current,
      outcome.kind === 'success'
        ? `Movimiento registrado.${outcome.receipt ? ' Deshacer disponible.' : ''}`
        : outcome.message,
    )
  }, [outcome])

  const item: InboxItem | undefined = useMemo(
    () => (itemId === undefined ? undefined : items.find((entry) => entry.id === itemId)),
    [itemId, items],
  )

  const clearAutoClose = useCallback(() => {
    if (autoCloseRef.current !== null) {
      clearTimeout(autoCloseRef.current)
      autoCloseRef.current = null
    }
  }, [])

  const finish = useCallback(() => {
    clearAutoClose()
    try {
      control.finishInboxAction()
    } catch {
      // An unimplemented stub or an Activity already finishing must not keep
      // the sheet alive.
    }
  }, [clearAutoClose, control])

  useEffect(() => {
    scrimTap.onTap = () => {
      // Closing before the outcome is known would drop the tap without
      // registering anything; the watchdog still closes a sheet whose runtime
      // never boots, and the prompt survives so the user can retry.
      if (outcome.kind === 'pending') return
      finish()
    }
  }, [finish, outcome.kind, scrimTap])

  useEffect(() => {
    return () => scrimTap.dispose()
  }, [scrimTap])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (card !== null) {
      card.opacity = 0
      card.setScale(0.98, 0.98, 1)
      card.setTranslation(0, spacing.lg, 0)
      card
        .animateSpring(motion.surfaceEnter, 0.82, () => {
          card.setScale(1, 1, 1)
          card.setTranslation(0, 0, 0)
          card.opacity = 1
        })
        .startAnimation()
    }

    const scrim = scrimRef.current
    if (scrim !== null) {
      scrim.opacity = 0
      scrim
        .animate(motion.surfaceEnter, motion.curve, () => {
          scrim.opacity = 1
        })
        .startAnimation()
    }
  }, [motion.curve, motion.surfaceEnter, spacing.lg])

  useLayoutEffect(() => {
    if (outcome.kind !== 'success' && outcome.kind !== 'error') return
    const icon = outcome.kind === 'success' ? checkRef.current : errorIconRef.current
    if (icon === null) return
    icon.opacity = 0
    icon.setScale(0.7, 0.7, 1)
    icon
      .animate(motion.surfaceEnter, motion.curve, () => {
        icon.opacity = 1
        icon.setScale(1, 1, 1)
      })
      .startAnimation()
  }, [motion.curve, motion.surfaceEnter, outcome.kind])

  useLayoutEffect(() => {
    if (outcome.kind !== 'success') return
    const line = countdownRef.current
    if (line === null) return
    line.setScale(1, 1, 1)
    line
      .animate(SUCCESS_AUTO_CLOSE_MS / 1000, motion.curve, () => {
        line.setScale(0.001, 1, 1)
      })
      .startAnimation()
  }, [motion.curve, outcome.kind])

  useEffect(() => {
    if (!loaded || startedRef.current) return

    if (itemId === undefined) {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({ kind: 'error', message: 'No encontramos el movimiento para registrar.' })
      return
    }

    if (request.action === 'ignore') {
      startedRef.current = true
      hapticSelection()
      try {
        ignore(itemId)
      } catch {
        // The native request can outlive the inbox document; closing is still safe.
      }
      finish()
      return
    }

    if (request.action !== 'register') {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({ kind: 'error', message: 'No encontramos el movimiento para registrar.' })
      return
    }

    if (item === undefined) {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({ kind: 'error', message: 'Este mensaje ya no está pendiente.' })
      return
    }

    if (!isOpenInboxItem(item)) {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({
        kind: 'error',
        message: item.error ?? 'Este mensaje ya no está pendiente.',
      })
      return
    }

    const view = resolveInboxAction(item, {
      capture: { state, todayISO },
      debts: state.debts,
      pockets: state.pockets,
      receivables: state.receivables,
      hasBankMatch: (obs) => !!rememberedParty(state, obs) || bankMatches(state, obs).length > 0,
      hasRecordedCollection: (amount, date) =>
        availableCollectionLinks(state, amount, date).length > 0,
      anchorDateISO,
    })
    // The prompt was published only because this item was clearly registrable.
    // The world can move between posting and tapping (the matched card is
    // deleted), so revalidate with the same rule the publisher used instead of
    // degrading a credit purchase into a cash expense.
    const eligibility = inboxPromptEligibility(item, view)
    if (!eligibility.eligible) {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({
        kind: 'error',
        message:
          item.error ??
          (eligibility.reason === 'unmatched-credit-purchase'
            ? 'La tarjeta de esta compra ya no está disponible. Revísala en la app.'
            : eligibility.reason === 'possible-ledger-duplicate'
              ? 'Este gasto podría estar registrado. Revísalo en la bandeja.'
              : eligibility.reason === 'possible-receivable-match'
                ? 'Este ingreso parece coincidir con una cuenta por cobrar. Revísalo en la app.'
                : eligibility.reason === 'unsupported-currency'
                  ? 'La moneda del mensaje no es COP. Revísalo en la app.'
                  : view.state === 'chooseAmount'
                    ? 'Hay varios montos en el mensaje. Elige el correcto en la app.'
                    : 'Este mensaje necesita revisión antes de registrarse.'),
      })
      return
    }
    if (view.state !== 'ready' || view.plan === null) {
      startedRef.current = true
      hapticNotification('warning')
      setOutcome({
        kind: 'error',
        message:
          item.error ??
          (view.state === 'chooseAmount'
            ? 'Hay varios montos en el mensaje. Elige el correcto en la app.'
            : 'Este mensaje necesita revisión antes de registrarse.'),
      })
      return
    }

    startedRef.current = true
    try {
      const result = confirm(itemId, {
        ...view.plan,
        displayedResult: item.result,
        quickPrompt: true,
      })
      if (result.ok) {
        hapticNotification('success')
        setOutcome({
          kind: 'success',
          view,
          ...(result.receipt !== undefined ? { receipt: result.receipt } : {}),
        })
      } else {
        const message = result.error ?? 'No se pudo registrar el movimiento.'
        if (item.duplicateOf !== undefined || message.includes('Registrar de todos modos')) {
          hapticNotification('warning')
        } else {
          hapticNotification('error')
        }
        setOutcome({ kind: 'error', message })
      }
    } catch {
      hapticNotification('error')
      setOutcome({ kind: 'error', message: 'No se pudo registrar el movimiento.' })
    }
  }, [
    anchorDateISO,
    confirm,
    finish,
    ignore,
    item,
    itemId,
    loaded,
    request.action,
    state.debts,
    state.pockets,
    state,
    todayISO,
  ])

  useEffect(() => {
    if (outcome.kind !== 'success') return
    autoCloseRef.current = setTimeout(() => {
      autoCloseRef.current = null
      finish()
    }, SUCCESS_AUTO_CLOSE_MS)
    return clearAutoClose
  }, [clearAutoClose, finish, outcome.kind])

  const dismiss = useCallback(() => {
    clearAutoClose()
    finish()
  }, [clearAutoClose, finish])

  const handleUndo = useCallback(() => {
    clearAutoClose()
    try {
      if (itemId !== undefined && undo(itemId) === true) {
        hapticSelection()
        finish()
        return
      }
    } catch {
      // Keep the sheet open so the failure is visible and can be reviewed.
    }
    hapticNotification('error')
    setOutcome({
      kind: 'error',
      message: 'No se pudo deshacer el registro. Revísalo en la bandeja.',
    })
  }, [clearAutoClose, finish, itemId, undo])

  const handleReview = useCallback(() => {
    clearAutoClose()
    hapticSelection()
    try {
      control.openInbox()
    } catch {
      // Opening the app is best-effort; the sheet still closes.
    }
    finish()
  }, [clearAutoClose, control, finish])

  const cardLabel =
    outcome.kind === 'success'
      ? 'Movimiento registrado'
      : outcome.kind === 'error'
        ? 'Registro no completado'
        : 'Registrando movimiento'
  useAccessibility(cardRef, cardLabel, 'text', true, false, NOOP, 'inbox-action-sheet')

  const view = outcome.kind === 'success' ? outcome.view : undefined
  const success =
    view !== undefined ? successDetail(view, pocketForView(view, state.pockets)) : undefined
  const pendingAmount =
    item !== undefined && (item.result.status === 'accepted' || item.result.status === 'review')
      ? item.result.observation?.amount
      : undefined

  const card = (
    <View
      ref={cardRef}
      isUserInteractionEnabled
      layout={{
        width: '100%',
        maxWidth: SHEET_MAX_WIDTH,
        padding: spacing.xl,
        paddingBottom: adaptive ? spacing.xl : insets.bottom + spacing.xl,
        gap: spacing.md,
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: colors.surface,
        cornerRadius: radii['2xl'],
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      {view !== undefined ? (
        <EnteringView key="success" layout={{ gap: spacing.md }}>
          <View layout={{ alignItems: 'center', gap: spacing.sm }}>
            <View
              ref={checkRef}
              layout={{
                width: 48,
                height: 48,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
            >
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 22, height: 22 }}
                style={{ tintColor: colors.primary }}
              />
            </View>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              textAlign="center"
            >
              {successHeadline(view)}
            </Text>
            <Text
              color={colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.displayLgMobile.fontSize}
              lineHeight={typography.displayLgMobile.lineHeight}
              textAlign="center"
              numberOfLines={1}
            >
              {formatCOP(successAmount(view))}
            </Text>
            {success?.detail !== undefined ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                textAlign="center"
              >
                {success.detail}
              </Text>
            ) : null}
            {success?.caption !== undefined ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
                textAlign="center"
              >
                {success.caption}
              </Text>
            ) : null}
          </View>

          <View layout={{ flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.sm }}>
            {outcome.kind === 'success' && outcome.receipt !== undefined ? (
              <Button
                title="Deshacer"
                variant="secondary"
                layout={{ flex: 1 }}
                accessibilityLabel="Deshacer registro"
                accessibilityIdentifier="inbox-action-undo"
                onPress={handleUndo}
              />
            ) : null}
            <Button
              title="Listo"
              layout={{ flex: 1 }}
              accessibilityLabel="Listo"
              accessibilityIdentifier="inbox-action-done"
              onPress={dismiss}
            />
          </View>
          <View
            layout={{ width: '100%', height: 2, overflow: 'hidden' }}
            style={{ background: colors.outlineVariant, cornerRadius: radii.full }}
          >
            <View
              ref={countdownRef}
              layout={{ width: '100%', height: 2 }}
              style={{ background: colors.primary, cornerRadius: radii.full }}
            />
          </View>
        </EnteringView>
      ) : outcome.kind === 'error' ? (
        <EnteringView key="error" layout={{ gap: spacing.md }}>
          <View layout={{ alignItems: 'center', gap: spacing.sm }}>
            <View
              ref={errorIconRef}
              layout={{
                width: 48,
                height: 48,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              style={{
                background:
                  item?.duplicateOf !== undefined ? colors.warningContainer : colors.errorContainer,
                cornerRadius: radii.full,
              }}
            >
              <Icon
                name="alert"
                resizeMode="contain"
                layout={{ width: 22, height: 22 }}
                style={{
                  tintColor:
                    item?.duplicateOf !== undefined ? colors.onWarningContainer : colors.error,
                }}
              />
            </View>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
              textAlign="center"
            >
              {item?.duplicateOf !== undefined ? 'Posible duplicado' : 'No se pudo registrar'}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              textAlign="center"
            >
              {outcome.message}
            </Text>
          </View>

          <View layout={{ gap: spacing.sm, paddingTop: spacing.sm }}>
            <Button
              title="Cerrar"
              variant="secondary"
              fullWidth
              accessibilityLabel="Cerrar"
              accessibilityIdentifier="inbox-action-close"
              onPress={dismiss}
            />
            <Button
              title="Revisar en la app"
              fullWidth
              accessibilityLabel="Revisar en la app"
              accessibilityIdentifier="inbox-action-review"
              onPress={handleReview}
            />
          </View>
        </EnteringView>
      ) : (
        <View layout={{ alignItems: 'center', gap: spacing.xs }}>
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            Registrando…
          </Text>
          {pendingAmount !== undefined ? (
            <Text
              color={colors.onSurface}
              font={fonts.tabularBold}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
            >
              {formatCOP(pendingAmount)}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  )
  return (
    <View layout={{ flex: 1 }}>
      <View
        ref={scrimRef}
        gestureRecognizers={scrimRecognizers}
        isUserInteractionEnabled
        layout={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
        style={{ background: colors.scrim }}
      />
      <View
        layout={{
          position: 'absolute',
          ...(adaptive
            ? {
                top: insets.top,
                bottom: insets.bottom,
                left: insets.left,
                right: insets.right,
                justifyContent: 'center',
              }
            : { left: 0, right: 0, bottom: 0 }),
          paddingHorizontal: spacing.pageMargin,
          alignItems: 'center',
        }}
      >
        {headerMode === 'compact' ? (
          <ScrollView
            layout={{ flex: 1, width: '100%', maxWidth: SHEET_MAX_WIDTH }}
            contentInsetAdjustmentBehavior="never"
          >
            <ScrollViewContent layout={{ flexGrow: 1, justifyContent: 'center' }}>
              {card}
            </ScrollViewContent>
          </ScrollView>
        ) : (
          card
        )}
      </View>
    </View>
  )
}
