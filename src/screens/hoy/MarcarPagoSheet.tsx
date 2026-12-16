import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, Card, SheetFormLayout, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { summarizeOccurrencePayments } from '../../domain/occurrencePayment'
import { OPERATING_POCKET_ID, pocketName } from '../../domain/pockets'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
import { vehiclePaymentSource } from '../../domain/vehicleGoalActions'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useCommitments,
  useFinancialActions,
  useFinancialState,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { PaymentPocket, paymentPocket } from '../timeline/PaymentPocket'
import { VehiclePaymentSource } from '../vehicle/VehiclePaymentSource'

export function MarcarPagoSheet({
  route,
}: {
  route: ScreenRouteProp<RootStackParamList, 'MarcarPagoSheet'>
}) {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'MarcarPagoSheet'>>()
  const { toggleOccurrencePaid } = useFinancialActions()
  const commitments = useCommitments()
  const state = useFinancialState()
  const { colors, spacing, typography } = useTheme()
  const [alreadyIncluded, setAlreadyIncluded] = useState(false)
  const [operating, setOperating] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const [error, setError] = useState<string>()
  const snapshot = state.paidOccurrenceSnapshots?.[route.params.occurrenceKey]

  const commitment = commitments.find((item) => item.key === route.params.occurrenceKey)
  // Occurrences before the projection anchor (e.g. a document registered
  // already expired) never become commitments, but they are still payable:
  // resolve them straight from their rule, like the store does when paying.
  const fallbackEvent =
    commitment === undefined ? ruleOccurrenceEventFor(state, route.params.occurrenceKey) : null
  const fallbackSummary =
    fallbackEvent !== null && !fallbackEvent.skipped
      ? summarizeOccurrencePayments(
          state,
          route.params.occurrenceKey,
          snapshot?.expectedAmount ?? fallbackEvent.amount,
        )
      : null
  const income = commitment
    ? commitment.direction === 'in' && commitment.source === 'rule'
    : fallbackEvent?.kind === 'income'
  const action = income ? 'Confirmar ingreso' : 'Confirmar pago'
  const includedLabel = income
    ? 'Ya está incluido en mi saldo'
    : 'El pago ya está incluido en mi saldo real'
  const payable =
    commitment !== undefined
      ? (income || commitment.direction === 'out') &&
        (commitment.status === 'pending' || commitment.status === 'overdue')
      : fallbackEvent !== null &&
        !fallbackEvent.skipped &&
        (income || fallbackEvent.kind === 'expense') &&
        state.paidOccurrenceKeys[route.params.occurrenceKey] !== true
  const title = commitment?.title ?? fallbackEvent?.title ?? route.params.fallbackTitle
  const amount =
    (commitment?.remainingAmount !== undefined
      ? Math.abs(commitment.remainingAmount)
      : commitment?.amount) ??
    (fallbackSummary?.remainingAmount !== undefined
      ? Math.abs(fallbackSummary.remainingAmount)
      : fallbackEvent !== null
        ? Math.abs(fallbackEvent.amount)
        : route.params.fallbackAmount)
  const dateISO =
    commitment?.scheduledDateISO ??
    snapshot?.remainingExpectedDateISO ??
    fallbackEvent?.scheduledDateISO ??
    route.params.fallbackDateISO
  const source =
    alreadyIncluded || income
      ? undefined
      : vehiclePaymentSource(state, route.params.occurrenceKey, amount, operating)

  const payment =
    !alreadyIncluded && !income && (commitment ?? fallbackEvent)?.source === 'rule'
      ? paymentPocket(
          state,
          amount - (source?.topUp ?? 0),
          commitment?.pocketId ?? fallbackEvent?.pocketId ?? OPERATING_POCKET_ID,
          selectedId,
          source?.pocketId ?? snapshot?.pocketId,
        )
      : undefined

  const handleConfirm = () => {
    if (!payable) return
    const result = toggleOccurrencePaid(
      route.params.occurrenceKey,
      true,
      !alreadyIncluded,
      undefined,
      source,
      undefined,
      payment?.paymentPocketId,
    )
    if (!result.ok) {
      hapticNotification('error')
      setError(result.error)
      return
    }
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={action}
      onClose={() => navigation.goBack()}
      footer={
        <Button
          fullWidth
          title={
            payment?.impact?.overdrawn
              ? 'Dejar en negativo'
              : income
                ? 'Ya lo recibí'
                : 'Confirmar pago'
          }
          variant="primary"
          disabled={!payable || Boolean(payment && !payment.pocket)}
          onPress={handleConfirm}
        />
      }
    >
      <View layout={{ gap: spacing.lg }}>
        <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.xs }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
          >
            {title}
          </Text>
          <Text
            color={colors.primary}
            fontSize={typography.headlineMd.fontSize}
            lineHeight={typography.headlineMd.lineHeight}
            fontWeight={typography.headlineMd.fontWeight}
          >
            {formatCOP(amount)}
          </Text>
          {dateISO.length > 0 ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {formatSpanishDate(dateISO, 'medium')}
            </Text>
          ) : null}
        </Card>

        {payable ? (
          <>
            {payment ? (
              <PaymentPocket
                occurrenceKey={route.params.occurrenceKey}
                payment={payment}
                onSelect={(id) => {
                  setSelectedId(id)
                  setError(undefined)
                }}
              />
            ) : null}
            <ToggleSwitch
              value={alreadyIncluded}
              onValueChange={(value) => {
                setAlreadyIncluded(value)
                setError(undefined)
              }}
              label={includedLabel}
              accessibilityLabel={includedLabel}
            />
            {source ? (
              <VehiclePaymentSource
                source={source}
                operating={operating}
                onChange={(value) => {
                  setOperating(value)
                  setError(undefined)
                }}
              />
            ) : null}
            {error ? (
              <Text color={colors.error} fontSize={typography.bodySm.fontSize}>
                {error}
              </Text>
            ) : null}
            {!payment ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {alreadyIncluded
                  ? 'Tu saldo no cambiará.'
                  : income
                    ? `Se sumarán ${formatCOP(amount)} a ${pocketName(state, snapshot?.pocketId ?? commitment?.pocketId ?? fallbackEvent?.pocketId ?? OPERATING_POCKET_ID)}.`
                    : `Se descontarán ${formatCOP(amount)} de «${pocketName(state, source?.pocketId ?? snapshot?.pocketId ?? commitment?.pocketId ?? fallbackEvent?.pocketId ?? OPERATING_POCKET_ID)}» al confirmar.`}
              </Text>
            ) : null}
          </>
        ) : (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            {income ? 'Este ingreso ya no está pendiente.' : 'Este pago ya no está pendiente.'}
          </Text>
        )}
      </View>
    </SheetFormLayout>
  )
}
