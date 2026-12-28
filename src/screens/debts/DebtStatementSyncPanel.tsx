import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Button } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { Debt } from '../../domain/types'
import { isValidISODate } from '../../domain/validation'
import type { FinancialStoreActions } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'

export function DebtStatementSyncPanel({
  debt,
  todayISO,
  suggestedDateISO,
  sync,
  onCancel,
  onSuccess,
}: {
  debt: Debt
  todayISO: string
  suggestedDateISO?: string
  sync: FinancialStoreActions['syncDebtStatement']
  onCancel: () => void
  onSuccess: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  // Keep the snapshot used to prepare the review: the store rejects stale edits.
  const [expectedDebt] = useState(debt)
  const [balance, setBalance] = useState(debt.balance)
  const [balanceEmpty, setBalanceEmpty] = useState(false)
  const [dateISO, setDateISO] = useState('')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [review, setReview] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dateValid = isValidISODate(dateISO) && dateISO >= todayISO
  const canReview = !balanceEmpty && Number.isSafeInteger(balance) && balance > 0 && dateValid
  const calendarDate = isValidISODate(dateISO)
    ? dateISO
    : suggestedDateISO && isValidISODate(suggestedDateISO) && suggestedDateISO >= todayISO
      ? suggestedDateISO
      : todayISO

  return (
    <View layout={{ gap: spacing.md, paddingBottom: spacing.lg }}>
      <Text {...typography.titleLg} color={colors.onSurface}>
        Actualizar mi crédito
      </Text>
      {review ? (
        <>
          <Text {...typography.bodyMd} color={colors.onSurface}>
            {`Saldo anterior: ${formatCOP(expectedDebt.balance)}\nSaldo actualizado: ${formatCOP(balance)}\nPróximo pago: ${formatSpanishDate(dateISO, 'medium')}`}
          </Text>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            Las cuotas anteriores a la fecha elegida dejarán de aparecer pendientes. No se registran
            pagos ni se mueven bolsillos.
          </Text>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            El historial se conserva, pero los pagos anteriores ya no se pueden deshacer. La
            proyección y los intereses posteriores son estimados.
          </Text>
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {`El día de pago actual es ${expectedDebt.paymentDay}. Si la fecha elegida corresponde a otro día, se usará ese nuevo día para las cuotas posteriores, excepto cuando sea un recorte por fin de mes.`}
          </Text>
          {error ? (
            <Text {...typography.bodyMd} color={colors.error}>
              {error}
            </Text>
          ) : null}
          <Button
            title="Confirmar actualización"
            fullWidth
            disabled={!canReview}
            onPress={() => {
              if (!canReview) return
              const result = sync(expectedDebt.id, {
                balance,
                nextPaymentDateISO: dateISO,
                expectedDebt,
              })
              if (!result.ok) {
                setError(result.error)
                return
              }
              onSuccess()
            }}
          />
          <Button
            title="Volver a editar"
            variant="secondary"
            fullWidth
            onPress={() => {
              setReview(false)
              setError(null)
            }}
          />
        </>
      ) : (
        <>
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            ¿El saldo o la fecha de tu próximo pago cambiaron? Actualízalos sin registrar pagos de
            nuevo.
          </Text>
          <MoneyInput
            label="Saldo actual de tu crédito"
            value={balance}
            initialEmptyIfZero={false}
            error={
              !balanceEmpty && (!Number.isSafeInteger(balance) || balance <= 0)
                ? 'Ingresa un saldo válido mayor a $0.'
                : undefined
            }
            onEmptyChange={setBalanceEmpty}
            onChangeValue={setBalance}
          />
          <MovementDateField
            label="Fecha de tu próximo pago"
            value={dateISO}
            placeholder="Elegir fecha"
            error={dateISO && !dateValid ? 'Elige una fecha válida desde hoy.' : undefined}
            actions={[]}
            open={false}
            onToggle={() => {}}
            onCalendar={() => setCalendarOpen(true)}
          />
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {`Día de pago actual: ${expectedDebt.paymentDay}. Si eliges otro día, será el día recurrente de las cuotas posteriores, salvo que la fecha sea un recorte por fin de mes.`}
          </Text>
          {calendarOpen ? (
            <View layout={{ gap: spacing.sm }}>
              <MovementCalendar
                value={calendarDate}
                today={todayISO}
                showQuickDays={false}
                onMonthChange={() => {}}
                onSelect={(date) => {
                  setDateISO(date)
                  setCalendarOpen(false)
                }}
              />
              <Button
                title="Cerrar calendario sin elegir"
                variant="ghost"
                fullWidth
                onPress={() => setCalendarOpen(false)}
              />
            </View>
          ) : null}
          <Button
            title="Revisar actualización"
            disabled={!canReview || calendarOpen}
            fullWidth
            onPress={() => setReview(true)}
          />
        </>
      )}
      <Button title="Cancelar actualización" variant="ghost" fullWidth onPress={onCancel} />
    </View>
  )
}
