import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, Card, SheetFormLayout, TextField, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { analyzeMessage } from '../../domain/inbox/pipeline'
import type {
  EngineResult,
  RejectReason,
  ReviewReason,
  TransactionObservation,
  TransactionType,
} from '../../domain/inbox/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialStore } from '../../state/FinancialStore'
import { type InboxReceipt, useInboxActions } from '../../state/inboxActions'
import { useTheme } from '../../theme/tokens'
import { cashEffectCopy } from './bankCopy'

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
  const { state, todayISO } = useFinancialStore()
  const { confirm, undo } = useInboxActions()
  const { colors, spacing, typography, fonts } = useTheme()

  const [text, setText] = useState(route.params?.prefill ?? '')
  const [result, setResult] = useState<EngineResult | null>(null)
  const [receipt, setReceipt] = useState<InboxReceipt | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [affectsCash, setAffectsCash] = useState(true)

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
  const canConfirm = draft !== undefined && receipt === null && observation?.type !== 'card_payment'

  const analyze = () => {
    const body = text.trim()
    if (body === '') {
      setError(true)
      setMessage('Pega el mensaje del banco antes de analizarlo.')
      return
    }

    const next = analyzeMessage(
      {
        id: `paste-${Date.now()}`,
        source: 'paste',
        body,
        receivedAtISO: `${todayISO}T12:00:00`,
      },
      { todayISO },
    )
    setResult(next)
    setReceipt(null)
    setError(false)
    setMessage('')

    if (next.status === 'accepted') {
      setAffectsCash(next.observation.occurredAtISO >= state.anchorDateISO)
    } else if (next.status === 'review' && next.observation !== undefined) {
      setAffectsCash(next.observation.occurredAtISO >= state.anchorDateISO)
    }
  }

  const register = () => {
    if (draft === undefined) return
    const outcome = confirm(draft, { affectsCash })
    if (!outcome.ok) {
      setError(true)
      setMessage(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    setReceipt(outcome.receipt ?? null)
    setError(false)
    setMessage(outcome.receipt?.summary ?? 'Movimiento registrado.')
  }

  const handleUndo = () => {
    if (receipt === null) return
    undo(receipt)
    setReceipt(null)
    setError(false)
    setMessage('Movimiento deshecho.')
  }

  return (
    <SheetFormLayout
      title="Analizar mensaje"
      subtitle="Pega un mensaje de Bancolombia y lo convertimos en un movimiento."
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
        <Button title="Analizar mensaje" variant="primary" fullWidth onPress={analyze} />
      </Card>

      {message !== '' ? (
        <Card variant={error ? 'warning' : 'low'} padding={spacing.md}>
          <Text
            color={error ? colors.error : colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {message}
          </Text>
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
            {draft?.title ?? typeLabel(observation.type)}
          </Text>

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {[
              formatSpanishDate(observation.occurredAtISO, 'medium'),
              draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
              accountLabel(observation),
              observation.counterpartyAccount !== undefined
                ? `a cuenta *${observation.counterpartyAccount}`
                : undefined,
            ]
              .filter((part) => part !== undefined)
              .join(' · ')}
          </Text>

          {result?.status === 'review' ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {reviewCopy(result.reason)}
            </Text>
          ) : null}

          {observation.warnings.includes('date_from_received') ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              El mensaje no trae fecha; usé la fecha de hoy.
            </Text>
          ) : null}

          {canConfirm ? (
            <View layout={{ gap: spacing.sm }}>
              <ToggleSwitch
                value={affectsCash}
                onValueChange={setAffectsCash}
                label="Afectar saldo"
              />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {cashEffectCopy(observation?.direction, affectsCash)}
              </Text>
              <Button
                title={affectsCash ? 'Registrar y pagar' : 'Registrar solo historial'}
                variant="primary"
                fullWidth
                onPress={register}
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
            lineHeight={typography.bodySm.lineHeight}
          >
            {reviewCopy(result.reason)}
          </Text>
        </Card>
      ) : null}
    </SheetFormLayout>
  )
}
