import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../../components/MoneyInput'
import {
  Button,
  Card,
  isValidISODateInput,
  SelectField,
  ToggleSwitch,
} from '../../../components/ui'
import type { SettlementDraft, SettlementReview } from '../../../domain/chat/settlement'
import { clearSettlementIssue } from '../../../domain/chat/settlementText'
import { addDaysISO, formatCOP } from '../../../domain/format'
import { activePockets, OPERATING_POCKET_ID, pocketDisplayLabel } from '../../../domain/pockets'
import type { FinancialState } from '../../../domain/types'
import { useTheme } from '../../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../../movements/MovementPickers'

interface SettlementCardProps {
  draft: SettlementDraft
  review: SettlementReview
  state: FinancialState
  todayISO: string
  onChange: (patch: Partial<SettlementDraft>) => void
  onCancel: () => void
  onConfirm: () => void
}

function BalanceLine({
  label,
  value,
  strong = false,
}: {
  label: string
  value?: number
  strong?: boolean
}) {
  const { colors, fonts, spacing, typography } = useTheme()
  if (value === undefined) return null
  const type = strong ? typography.titleLg : typography.bodyMd
  return (
    <View
      layout={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: spacing.xs,
      }}
    >
      <Text {...type} color={strong ? colors.onSurface : colors.onSurfaceVariant}>
        {label}
      </Text>
      <Text
        font={strong ? fonts.tabularBold : fonts.tabularRegular}
        fontSize={type.fontSize}
        lineHeight={type.lineHeight}
        color={colors.onSurface}
      >
        {formatCOP(value)}
      </Text>
    </View>
  )
}

function SettlementConfirmation({
  warning,
  title,
  onConfirm,
}: {
  warning?: string
  title: string
  onConfirm: () => void
}) {
  const { spacing, colors, typography } = useTheme()
  const [acknowledged, setAcknowledged] = useState(false)
  return (
    <View layout={{ gap: spacing.sm }}>
      {warning ? (
        <Text {...typography.bodyMd} color={colors.onSurface}>
          {warning}
        </Text>
      ) : null}
      {warning && !acknowledged ? (
        <Button
          fullWidth
          title="Entiendo el aviso"
          variant="secondary"
          onPress={() => setAcknowledged(true)}
        />
      ) : (
        <Button fullWidth title={title} onPress={onConfirm} />
      )}
    </View>
  )
}

export function SettlementCard({
  draft,
  review,
  state,
  todayISO,
  onChange,
  onCancel,
  onConfirm,
}: SettlementCardProps) {
  const { spacing, colors, typography } = useTheme()
  const [datePicker, setDatePicker] = useState<'calendar' | 'quick' | null>(null)
  const selectDate = (dateISO: string) => {
    setDatePicker(null)
    onChange({ dateISO, issue: clearSettlementIssue(draft.issue, 'date') })
  }
  const { order, rows = [] } = review
  const collect = draft.direction === 'collect'
  const amount = order
    ? order.parts.reduce((sum, part) => sum + part.amount, order.extraIncome ?? 0)
    : (draft.amount ??
      draft.allocations?.reduce((sum, part) => sum + part.amount, draft.extraIncome ?? 0) ??
      0)
  const pocketOptions = activePockets(state).map((pocket) => ({
    value: pocket.id,
    label: pocketDisplayLabel(pocket),
    detail: formatCOP(pocket.balance),
  }))
  const party = draft.party?.trim()

  if (datePicker === 'calendar') {
    return (
      <Card variant="low" padding={spacing.sm} layout={{ gap: spacing.sm }}>
        <MovementCalendar
          value={isValidISODateInput(draft.dateISO) ? draft.dateISO : todayISO}
          today={todayISO}
          onSelect={selectDate}
          onMonthChange={() => {}}
          showQuickDays={false}
        />
        <Button
          title="Volver sin cambiar la fecha"
          variant="ghost"
          fullWidth
          onPress={() => setDatePicker(null)}
        />
      </Card>
    )
  }

  return (
    <Card variant="low" padding={spacing.md} layout={{ gap: spacing.md }}>
      <View layout={{ gap: spacing.xs }}>
        <Text {...typography.titleLg} color={colors.onSurface}>
          {review.title}
        </Text>
        {party && !draft.targetId && !review.title.toLowerCase().includes(party.toLowerCase()) ? (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {party.charAt(0).toUpperCase() + party.slice(1)}
          </Text>
        ) : null}
      </View>
      <MoneyInput
        label={collect ? 'Monto recibido' : 'Monto pagado'}
        value={amount}
        onChangeValue={(value) =>
          onChange({
            amount: value || undefined,
            mode: !collect && draft.mode === 'extra' ? 'extra' : undefined,
            allocations: undefined,
            extraIncome: undefined,
            issue: clearSettlementIssue(draft.issue, 'amount'),
          })
        }
      />
      {review.remaining !== undefined ? (
        <View layout={{ gap: spacing.xs }}>
          <BalanceLine label="Saldo anterior" value={review.before} />
          {!collect || order?.extraIncome ? (
            <BalanceLine label="Capital" value={review.principal} />
          ) : null}
          {!collect ? <BalanceLine label="Intereses" value={review.interest} /> : null}
          <BalanceLine label="Ingreso adicional" value={order?.extraIncome} />
          <BalanceLine
            label={collect ? 'Por cobrar' : 'Por pagar'}
            value={review.remaining}
            strong
          />
        </View>
      ) : null}

      {review.prompt ? (
        <Text {...typography.bodyMd} color={colors.onSurface}>
          {review.prompt}
        </Text>
      ) : null}
      {review.choices.map(({ label, patch }) => (
        <Card
          key={JSON.stringify(patch)}
          variant="container"
          padding={spacing.sm}
          layout={{ minHeight: 44, justifyContent: 'center' }}
          accessibilityLabel={label}
          onPress={() => onChange(patch)}
        >
          <Text {...typography.labelMd} color={colors.primary}>
            {label}
          </Text>
        </Card>
      ))}

      {rows.length > 0 ? (
        <View layout={{ gap: spacing.sm }}>
          <Text {...typography.titleMd} color={colors.onSurface}>
            {collect ? 'Distribución del cobro' : 'Distribución del pago'}
          </Text>
          {rows.map((row) => (
            <MoneyInput
              key={row.id}
              label={row.label}
              hint={`Saldo: ${formatCOP(row.balance)}`}
              value={row.amount}
              onChangeValue={(value) =>
                onChange({
                  allocations: rows.map(({ id, amount }) => ({
                    id,
                    amount: id === row.id ? value : amount,
                  })),
                })
              }
            />
          ))}
        </View>
      ) : null}

      <MovementDateField
        label={collect ? 'Fecha del cobro' : 'Fecha del pago'}
        value={draft.dateISO}
        open={datePicker === 'quick'}
        onToggle={() => setDatePicker(datePicker === 'quick' ? null : 'quick')}
        onCalendar={() => setDatePicker('calendar')}
        actions={[
          { label: 'Hoy', onPress: () => selectDate(todayISO) },
          { label: 'Ayer', onPress: () => selectDate(addDaysISO(todayISO, -1)) },
        ]}
      />
      <View layout={{ gap: spacing.xs }}>
        <SelectField
          label={collect ? 'Bolsillo de destino' : 'Bolsillo de origen'}
          options={pocketOptions}
          value={order?.pocketId ?? draft.pocketId ?? OPERATING_POCKET_ID}
          onChange={(pocketId) =>
            onChange({ pocketId, issue: clearSettlementIssue(draft.issue, 'pocket') })
          }
        />
        <ToggleSwitch
          label="Afectar saldo del bolsillo"
          value={draft.affectsCash}
          onValueChange={(affectsCash) => onChange({ affectsCash })}
        />
        {!draft.affectsCash ? (
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            El saldo del bolsillo se mantendrá igual.
          </Text>
        ) : null}
      </View>
      {order ? (
        <SettlementConfirmation
          key={JSON.stringify([
            order,
            review.warning,
            review.remaining,
            review.interest,
            review.principal,
          ])}
          title={collect ? 'Confirmar cobro' : 'Confirmar pago'}
          warning={review.warning}
          onConfirm={onConfirm}
        />
      ) : review.warning ? (
        <Text {...typography.bodyMd} color={colors.onSurface}>
          {review.warning}
        </Text>
      ) : null}
      <Button title="Cancelar" variant="ghost" fullWidth onPress={onCancel} />
    </Card>
  )
}
