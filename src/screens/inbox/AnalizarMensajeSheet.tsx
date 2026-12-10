import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Button, Card, SheetFormLayout, TextField, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { matchCreditCardForObservation } from '../../domain/inbox/cardMatch'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import { matchPocketForObservation } from '../../domain/inbox/pocketMatch'
import type {
  EngineResult,
  RejectReason,
  ReviewReason,
  TransactionObservation,
  TransactionType,
} from '../../domain/inbox/types'
import { pocketDisplayLabel } from '../../domain/pockets'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { type InboxReceipt, useInboxActions } from '../../state/inboxActions'
import {
  findRegisteredDuplicate,
  type MovementRecord,
  movementPartyKey,
  recordRegisteredMovement,
  removeRegisteredMovement,
} from '../../state/movementRegistry'
import { useTheme } from '../../theme/tokens'
import {
  cardPaymentEffectCopy,
  cardPurchaseEffectCopy,
  cashEffectCopy,
  installmentsLabel,
  issuerLabel,
  unmatchedCardPaymentCopy,
} from './bankCopy'

function typeLabel(type: TransactionType): string {
  switch (type) {
    case 'purchase':
      return 'Gasto'
    case 'income':
      return 'Ingreso'
    case 'withdrawal':
      return 'Retiro'
    case 'transfer_out':
      return 'Transferencia enviada'
    case 'transfer_in':
      return 'Transferencia recibida'
    case 'card_payment':
      return 'Pago de tarjeta'
    case 'refund':
      return 'Devolución'
  }
}

function rejectCopy(reason: RejectReason): string {
  switch (reason) {
    case 'otp':
      return 'Parece un código de verificación. No se registra.'
    case 'marketing':
      return 'Parece publicidad. No se registra.'
    case 'login':
      return 'Parece una alerta de inicio de sesión. No se registra.'
    case 'reminder':
      return 'Parece un recordatorio de pago, no un pago. No se registra.'
    case 'balance_only':
      return 'Solo trae saldo o cupo. No hay una transacción para registrar.'
    case 'statement':
      return 'Parece un extracto o estado de cuenta. No se registra.'
    case 'invalid_amount':
      return 'No pude leer un monto válido.'
    case 'not_transaction':
      return 'No encontré una transacción en el mensaje.'
  }
}

function reviewCopy(reason: ReviewReason): string {
  switch (reason) {
    case 'ambiguous_amount':
      return 'Hay más de un monto posible. Revisa el mensaje antes de registrar.'
    case 'direction_unknown':
      return 'No pude determinar si es gasto o ingreso.'
    case 'card_payment':
      return 'Pago de tarjeta de crédito: no se registra como gasto para evitar doble conteo.'
    case 'foreign_currency':
      return 'El monto no está en pesos. Revísalo manualmente.'
    case 'missing_merchant':
      return 'Falta el comercio. Revisa el mensaje.'
    case 'installment_amount':
      return 'El monto parece una cuota, no el total de la compra.'
    case 'low_confidence':
      return 'La lectura no es clara. Revisa los datos antes de registrar.'
    case 'external_transfer':
      return 'Transferencia a una cuenta externa. Si es entre tus cuentas, ignórala.'
    case 'future_date':
      return 'La fecha del mensaje es futura. Revísala antes de registrar.'
  }
}

function accountLabel(observation: TransactionObservation): string | undefined {
  if (observation.accountLast4 === undefined) return undefined
  if (observation.cardKind === 'credit') return `Tarjeta de crédito *${observation.accountLast4}`
  if (observation.cardKind === 'debit') return `Tarjeta débito *${observation.accountLast4}`
  return `Cuenta *${observation.accountLast4}`
}

export function AnalizarMensajeSheet({
  navigation,
  route,
}: {
  navigation: StackNavigationProp<RootStackParamList, 'AnalizarMensajeSheet'>
  route: ScreenRouteProp<RootStackParamList, 'AnalizarMensajeSheet'>
}) {
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { confirm, confirmCardPurchase, confirmCardPayment, undo } = useInboxActions()
  const { colors, spacing, typography, fonts } = useTheme()

  const [text, setText] = useState(route.params?.prefill ?? '')
  const [result, setResult] = useState<EngineResult | null>(null)
  const [receipt, setReceipt] = useState<InboxReceipt | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [affectsCash, setAffectsCash] = useState(true)
  const [envelopeId, setEnvelopeId] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<MovementRecord | null>(null)
  const recordedSourceIdRef = useRef<string | null>(null)

  const observation =
    result?.status === 'accepted'
      ? result.observation
      : result?.status === 'review'
        ? result.observation
        : undefined
  const draft =
    result?.status === 'accepted'
      ? result.draft
      : result?.status === 'review'
        ? result.draft
        : undefined
  const identity = result !== null && result.status !== 'rejected' ? result.identity : undefined
  const matchedCard = matchCreditCardForObservation(state.debts, observation)
  const isCardPurchase =
    observation !== undefined &&
    observation.type === 'purchase' &&
    observation.cardKind === 'credit' &&
    matchedCard !== undefined &&
    draft !== undefined
  const isCardPayment = observation !== undefined && observation.type === 'card_payment'
  const matchedPocket =
    !isCardPurchase && !isCardPayment
      ? matchPocketForObservation(state.pockets, observation)
      : undefined
  const installmentsTotal = observation?.installmentsCount ?? 1
  const canConfirm =
    receipt === null &&
    observation !== undefined &&
    ((isCardPayment && matchedCard !== undefined) || (!isCardPayment && draft !== undefined))

  const analyze = () => {
    const body = text.trim()
    if (body === '') {
      setError(true)
      setMessage('Pega el mensaje del banco antes de analizarlo.')
      return
    }

    const id = `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const next = analyzeMessage(
      {
        id,
        source: 'paste',
        body,
        receivedAtISO: `${todayISO}T12:00:00`,
      },
      { todayISO },
    )
    setEnvelopeId(id)
    recordedSourceIdRef.current = null
    setResult(next)
    setReceipt(null)
    setDuplicate(null)
    setError(false)
    setMessage('')

    if (next.status === 'accepted') {
      setAffectsCash(next.observation.occurredAtISO >= state.anchorDateISO)
    } else if (next.status === 'review' && next.observation !== undefined) {
      setAffectsCash(next.observation.occurredAtISO >= state.anchorDateISO)
    }
  }

  const movementDetails = () => {
    if (draft === undefined && observation === undefined) return undefined
    const amount = observation?.amount ?? draft?.amount
    const occurredAtISO = observation?.occurredAtISO ?? draft?.startDateISO
    const direction = observation?.direction ?? (draft?.kind === 'income' ? 'income' : 'expense')
    const party =
      observation !== undefined
        ? (observation.merchant ?? observation.payer ?? observation.location ?? matchedCard?.name)
        : draft?.title
    return {
      strongKey: identity?.strongKey,
      softKey: identity?.softKey,
      ...(amount !== undefined && Number.isFinite(amount)
        ? { amount: direction === 'income' ? Math.abs(amount) : -Math.abs(amount) }
        : {}),
      ...(occurredAtISO !== undefined ? { occurredAtISO } : {}),
      partyKey: movementPartyKey(party),
    }
  }

  const register = (allowDuplicate = false) => {
    if (observation === undefined) return
    if (!isCardPayment && draft === undefined) return
    if (isCardPayment && matchedCard === undefined) return
    const details = movementDetails()
    const sourceId =
      envelopeId ??
      recordedSourceIdRef.current ??
      `analizar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    recordedSourceIdRef.current = sourceId
    const duplicateRecord =
      details === undefined
        ? undefined
        : findRegisteredDuplicate({
            ...details,
            excludeSource: { kind: 'inbox' as const, id: sourceId },
          })
    if (duplicateRecord !== undefined && !allowDuplicate) {
      setDuplicate(duplicateRecord)
      setError(true)
      setMessage(
        'Este movimiento ya se registró antes. Si de verdad es otro movimiento, usa «Registrar de todos modos».',
      )
      return
    }

    const outcome =
      isCardPurchase && matchedCard !== undefined && draft !== undefined
        ? confirmCardPurchase(matchedCard.id, draft, installmentsTotal)
        : isCardPayment && matchedCard !== undefined
          ? confirmCardPayment(matchedCard.id, observation.amount, affectsCash)
          : confirm(
              matchedPocket !== undefined ? { ...draft!, pocketId: matchedPocket.id } : draft!,
              { affectsCash },
            )
    if (!outcome.ok) {
      setError(true)
      setMessage(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    if (details?.amount !== undefined && details.occurredAtISO !== undefined) {
      recordRegisteredMovement({
        strongKey: details.strongKey,
        softKey: details.softKey,
        amount: details.amount,
        occurredAtISO: details.occurredAtISO,
        partyKey: details.partyKey,
        sourceKind: 'inbox',
        sourceId,
      })
    }
    setDuplicate(null)
    setReceipt(outcome.receipt ?? null)
    setError(false)
    setMessage(outcome.receipt?.summary ?? 'Movimiento registrado.')
  }

  const handleUndo = () => {
    if (receipt === null) return
    undo(receipt)
    if (recordedSourceIdRef.current !== null) {
      removeRegisteredMovement('inbox', recordedSourceIdRef.current)
      recordedSourceIdRef.current = null
    }
    setReceipt(null)
    setDuplicate(null)
    setError(false)
    setMessage('Movimiento deshecho.')
  }

  return (
    <SheetFormLayout
      title="Analizar mensaje"
      subtitle="Pega un mensaje de tu banco y lo convertimos en un movimiento."
      onClose={() => navigation.goBack()}
    >
      <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
        <TextField
          label="Mensaje del banco"
          value={text}
          onChangeText={setText}
          multiline
          minHeight={160}
          placeholder="Bancolombia: Compraste COP45.000 en EXITO..."
        />
        <Button
          title="Analizar mensaje"
          accessibilityIdentifier="analyze-submit"
          variant="primary"
          fullWidth
          onPress={analyze}
        />
      </Card>

      {message !== '' ? (
        <Card variant={error ? 'warning' : 'low'} padding={spacing.md}>
          <Text
            color={error ? colors.error : colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {message}
          </Text>
        </Card>
      ) : null}

      {duplicate !== null ? (
        <Card variant="warning" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {duplicate.sourceKind === 'receipt'
              ? `Ya registraste ${formatCOP(Math.abs(duplicate.amount))} el ${formatSpanishDate(duplicate.occurredAtISO, 'short')} desde un comprobante.`
              : `Ya registraste ${formatCOP(Math.abs(duplicate.amount))} el ${formatSpanishDate(duplicate.occurredAtISO, 'short')} desde la bandeja.`}{' '}
            Regístralo otra vez solo si es un movimiento distinto.
          </Text>
          <Button
            title="Registrar de todos modos"
            variant="secondary"
            fullWidth
            onPress={() => register(true)}
          />
        </Card>
      ) : null}

      {observation !== undefined ? (
        <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.sm }}>
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.sm,
            }}
          >
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              {typeLabel(observation.type)}
            </Text>
            <Text
              color={colors.primary}
              font={fonts.tabularRegular}
              fontSize={typography.headlineMd.fontSize}
              lineHeight={typography.headlineMd.lineHeight}
              fontWeight={typography.headlineMd.fontWeight}
            >
              {formatCOP(observation.amount)}
            </Text>
          </View>

          <Text
            color={colors.onSurface}
            fontSize={typography.titleMd.fontSize}
            lineHeight={typography.titleMd.lineHeight}
            fontWeight={typography.titleMd.fontWeight}
          >
            {draft?.title ??
              (isCardPayment && matchedCard !== undefined
                ? `Pago ${matchedCard.name}`
                : typeLabel(observation.type))}
          </Text>

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {[
              issuerLabel(observation.issuerId),
              formatSpanishDate(observation.occurredAtISO, 'medium'),
              draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
              matchedCard !== undefined
                ? `${matchedCard.name}${matchedCard.cardLast4 !== undefined ? ` (*${matchedCard.cardLast4})` : ''}`
                : matchedPocket !== undefined
                  ? pocketDisplayLabel(matchedPocket)
                  : accountLabel(observation),
              isCardPurchase ? installmentsLabel(installmentsTotal) : undefined,
              observation.counterpartyAccount !== undefined
                ? `a cuenta *${observation.counterpartyAccount}`
                : undefined,
            ]
              .filter((part) => part !== undefined)
              .join(' · ')}
          </Text>

          {result?.status === 'review' &&
          !(result.reason === 'card_payment' && matchedCard !== undefined) ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              {result.reason === 'card_payment' && matchedCard === undefined
                ? unmatchedCardPaymentCopy()
                : reviewCopy(result.reason)}
            </Text>
          ) : null}

          {observation.warnings.includes('date_from_received') ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              fontWeight={typography.bodySm.fontWeight}
              lineHeight={typography.bodySm.lineHeight}
            >
              El mensaje no trae fecha; usé la fecha de hoy.
            </Text>
          ) : null}

          {canConfirm ? (
            <View layout={{ gap: spacing.sm }}>
              {!isCardPurchase ? (
                <ToggleSwitch
                  value={affectsCash}
                  onValueChange={setAffectsCash}
                  label="Afectar saldo"
                />
              ) : null}
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                fontWeight={typography.bodySm.fontWeight}
                lineHeight={typography.bodySm.lineHeight}
              >
                {isCardPurchase && matchedCard !== undefined
                  ? cardPurchaseEffectCopy(matchedCard.name, installmentsTotal)
                  : isCardPayment && matchedCard !== undefined
                    ? cardPaymentEffectCopy(matchedCard.name, affectsCash)
                    : cashEffectCopy(observation?.direction, affectsCash)}
              </Text>
              <Button
                title={
                  isCardPurchase && matchedCard !== undefined
                    ? `Registrar en ${matchedCard.name} · ${installmentsLabel(installmentsTotal)}`
                    : isCardPayment && matchedCard !== undefined
                      ? affectsCash
                        ? `Registrar pago a ${matchedCard.name}`
                        : 'Registrar pago (historial)'
                      : affectsCash
                        ? 'Registrar y pagar'
                        : 'Registrar solo historial'
                }
                variant="primary"
                fullWidth
                onPress={() => register(false)}
              />
            </View>
          ) : null}

          {receipt !== null ? (
            <View layout={{ gap: spacing.sm }}>
              <Button title="Deshacer" variant="secondary" fullWidth onPress={handleUndo} />
            </View>
          ) : null}
        </Card>
      ) : null}

      {result?.status === 'rejected' ? (
        <Card variant="warning" padding={spacing.md}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {rejectCopy(result.reason)}
          </Text>
        </Card>
      ) : null}

      {result?.status === 'review' && observation === undefined ? (
        <Card variant="warning" padding={spacing.md}>
          <Text
            color={colors.onWarningContainer}
            fontSize={typography.bodySm.fontSize}
            fontWeight={typography.bodySm.fontWeight}
            lineHeight={typography.bodySm.lineHeight}
          >
            {reviewCopy(result.reason)}
          </Text>
        </Card>
      ) : null}
    </SheetFormLayout>
  )
}
