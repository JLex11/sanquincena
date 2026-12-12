import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, Card, SheetFormLayout, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { summarizeOccurrencePayments } from '../../domain/occurrencePayment'
import { OPERATING_POCKET_ID, pocketName } from '../../domain/pockets'
import { ruleOccurrenceEventFor } from '../../domain/ruleOccurrence'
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

  const commitment = commitments.find((item) => item.key === route.params.occurrenceKey)
  // Occurrences before the projection anchor (e.g. a document registered
  // already expired) never become commitments, but they are still payable:
  // resolve them straight from their rule, like the store does when paying.
  const fallbackEvent =
    commitment === undefined ? ruleOccurrenceEventFor(state, route.params.occurrenceKey) : null
  const fallbackSummary =
    fallbackEvent !== null && !fallbackEvent.skipped
      ? summarizeOccurrencePayments(state, route.params.occurrenceKey, fallbackEvent.amount)
      : null
  const payable =
    commitment !== undefined
      ? commitment.direction === 'out' &&
        (commitment.status === 'pending' || commitment.status === 'overdue')
      : fallbackEvent !== null &&
        !fallbackEvent.skipped &&
        fallbackEvent.kind === 'expense' &&
        state.paidOccurrenceKeys[route.params.occurrenceKey] !== true
  const title = commitment?.title ?? fallbackEvent?.title ?? route.params.fallbackTitle
  const amount =
    commitment?.amount ??
    (fallbackSummary?.remainingAmount !== undefined
      ? Math.abs(fallbackSummary.remainingAmount)
      : fallbackEvent !== null
        ? Math.abs(fallbackEvent.amount)
        : route.params.fallbackAmount)
  const dateISO =
    commitment?.scheduledDateISO ?? fallbackEvent?.scheduledDateISO ?? route.params.fallbackDateISO

  const handleConfirm = () => {
    if (!payable) return
    toggleOccurrencePaid(route.params.occurrenceKey, true, !alreadyIncluded)
    hapticNotification('success')
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title="Confirmar pago"
      subtitle="Revisa el movimiento antes de registrarlo."
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Cancelar" variant="secondary" onPress={() => navigation.goBack()} />
          <Button
            layout={{ flex: 1 }}
            title="Confirmar pago"
            variant="primary"
            disabled={!payable}
            onPress={handleConfirm}
          />
        </View>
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
            <ToggleSwitch
              value={alreadyIncluded}
              onValueChange={setAlreadyIncluded}
              label="El pago ya está incluido en mi saldo real"
              accessibilityLabel="El pago ya está incluido en mi saldo real"
            />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              {alreadyIncluded
                ? `Solo historial. Registraremos ${formatCOP(amount)} sin cambiar tu saldo.`
                : `Se descontarán ${formatCOP(amount)} de «${pocketName(state, commitment?.pocketId ?? fallbackEvent?.pocketId ?? OPERATING_POCKET_ID)}» al confirmar.`}
            </Text>
          </>
        ) : (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodyMd.fontSize}
            lineHeight={typography.bodyMd.lineHeight}
          >
            Este pago ya no está pendiente.
          </Text>
        )}
      </View>
    </SheetFormLayout>
  )
}
