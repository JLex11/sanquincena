import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Button, EnteringView, SelectField, ToggleSwitch } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { type BankMatch, bankMatches } from '../../domain/inbox/bankResolution'
import type { IdentityKeys, TransactionObservation } from '../../domain/inbox/types'
import { activePockets, pocketDisplayLabel } from '../../domain/pockets'
import { hapticSelection } from '../../native/haptics'
import { previouslyLinkedPaymentCount } from '../../state/availableCollectionLinks'
import { useFinancialState } from '../../state/financialSelectors'
import { registeredCollectionIds } from '../../state/movementRegistry'
import { useTheme } from '../../theme/tokens'
import { type DebtChoice, initialDebtSplit, payableGroups, reviewDebtSplit } from './debtSplit'

export function useBankChoices(
  obs: TransactionObservation | undefined,
  source: string | null | undefined,
  affectsCash: boolean,
  duplicate: boolean,
  identity?: IdentityKeys,
) {
  const state = useFinancialState()
  const [different, setDifferent] = useState<string>()
  const [dismissed, setDismissed] = useState<string>()
  const [choosingDebt, setChoosingDebt] = useState<string>()
  const [chosenParty, setChosenParty] = useState<{ scope: string; value: string }>()
  const scope = JSON.stringify([
    source,
    obs?.occurredAtISO,
    obs?.amount,
    obs?.type,
    obs?.merchant,
    obs?.payer,
    obs?.direction,
    obs?.accountLast4,
    obs?.counterpartyAccount,
    obs?.reference,
  ])
  const previous =
    !duplicate &&
    identity &&
    obs?.type === 'transfer_out' &&
    obs.direction === 'expense' &&
    obs.currency === 'COP' &&
    scope !== different
      ? previouslyLinkedPaymentCount(state, identity, obs.amount)
      : 0
  const choices =
    obs && !previous && (scope !== dismissed || obs.type === 'transfer_out')
      ? bankMatches(state, obs, registeredCollectionIds(), true).filter(
          (row) =>
            (!duplicate || row.kind === 'existing') && (affectsCash || row.kind !== 'transfer'),
        )
      : []
  const debts = choices.filter((row) => row.kind === 'debt')
  const total = obs?.amount ?? 0
  const manual = choosingDebt === scope
  const targeted = debts.filter((row) => row.suggested)
  const groups = payableGroups(manual ? debts : targeted, total)
  const askParty =
    (manual || dismissed !== scope) &&
    groups.some((group) => group.rows.length > 1) &&
    (manual
      ? groups.length > 1 || groups[0]?.rows.length !== debts.length
      : groups.length > 1 && choices.every((row) => row.kind === 'debt'))
  const partyScope = JSON.stringify([scope, manual, groups.map((g) => g.rows.map((row) => row.id))])
  const selectedParty = askParty && chosenParty?.scope === partyScope ? chosenParty.value : ''
  const selectedGroup = groups.find((group) => group.value === selectedParty)
  const focused = !manual && dismissed !== scope && targeted.some((d) => d.partyMatch)
  const candidates = selectedGroup?.rows ?? (focused ? targeted : debts)
  const singles = debts.filter((row) => row.maximum >= total)
  const canSplit =
    candidates.length > 1 && candidates.reduce((sum, row) => sum + row.maximum, 0) >= total
  const suggestions = choices.filter(
    (row) => row.kind !== 'debt' || (row.suggested && row.maximum >= total),
  )
  const paymentLinks = suggestions.filter((row) => row.kind === 'existing' && row.payments)
  const matches = selectedGroup
    ? selectedGroup.rows.filter((d) => d.maximum >= total)
    : manual
      ? singles
      : dismissed === scope
        ? []
        : suggestions
  const splitOnly = (manual || focused) && canSplit && !matches.length
  const openDebt =
    !manual &&
    ((focused && targeted.length < debts.length) ||
      (!askParty && singles.length > matches.filter((row) => row.kind === 'debt').length) ||
      (!focused && canSplit && !matches.some((row) => row.kind === 'debt')))
      ? () => setChoosingDebt(scope)
      : undefined
  const onOther = () => {
    setChoosingDebt(undefined)
    setChosenParty(undefined)
    setDismissed(scope)
  }
  const bank =
    (previous || matches.length || splitOnly || askParty) && obs
      ? {
          partyPicker: askParty
            ? {
                value: selectedParty,
                options: [
                  { value: '', label: 'Elegir' },
                  ...groups.map((g) => ({
                    label: g.label,
                    value: g.value,
                    detail: g.rows.length > 1 ? `${g.rows.length} deudas` : g.rows[0]!.title,
                  })),
                  ...(manual ? [{ value: 'all', label: 'Todas las deudas' }] : []),
                ],
                onChange: (value: string) => setChosenParty({ scope: partyScope, value }),
              }
            : undefined,
          previous,
          matches,
          splitOptions: canSplit ? candidates : [],
          splitOnly,
          affectsCash,
          onOther: previous ? () => setDifferent(scope) : onOther,
          scope: JSON.stringify([
            scope,
            previous,
            choosingDebt,
            focused,
            selectedParty,
            debts.map((d) => d.id),
            paymentLinks.map((row) => row.id),
          ]),
          hasPaymentLink: !!previous || (!manual && paymentLinks.length > 0),
          amount: obs.amount,
          openDebt: paymentLinks.length ? undefined : openDebt,
        }
      : undefined
  return { bank, openDebt }
}

const actions = {
  debt: 'Confirmar pago de deuda',
  existing: 'Vincular sin cambiar el saldo',
  scheduled: 'Confirmar movimiento',
  refund: 'Aplicar devolución',
  transfer: 'Registrar transferencia',
}
export function BankMatchChoice({
  partyPicker,
  previous,
  matches,
  splitOptions,
  splitOnly,
  onOther,
  onConfirm,
  affectsCash,
  onCashChange,
  amount,
  openDebt,
}: {
  matches: BankMatch[]
  previous: number
  partyPicker?: {
    value: string
    options: { value: string; label: string; detail?: string }[]
    onChange: (value: string) => void
  }
  splitOptions: DebtChoice[]
  splitOnly: boolean
  onOther: () => void
  onConfirm: (match: BankMatch) => void
  affectsCash: boolean
  onCashChange: (value: boolean) => void
  amount: number
  openDebt?: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  const [selected, select] = useState('')
  const [origin, setOrigin] = useState<string>()
  const [amounts, setAmounts] = useState(() => initialDebtSplit(splitOptions, amount))
  const split = reviewDebtSplit(splitOptions, amount, amounts)
  const onlyDebts = matches.every((row) => row.kind === 'debt')
  const [splitting, setSplitting] = useState(splitOnly || (onlyDebts && split.complete))
  const pockets = activePockets(useFinancialState())
  const picker = partyPicker ? (
    <SelectField
      label="¿A quién le pagaste?"
      {...partyPicker}
      onChange={(value) => {
        hapticSelection()
        partyPicker.onChange(value)
      }}
    />
  ) : null
  if (partyPicker && !partyPicker.value)
    return (
      <EnteringView layout={{ gap: spacing.sm }}>
        {picker}
        {openDebt ? (
          <Button
            title="Elegir otra deuda"
            variant="ghost"
            fullWidth
            onPress={() => {
              hapticSelection()
              openDebt()
            }}
          />
        ) : null}
        <Button
          title="Es otro movimiento"
          variant="ghost"
          fullWidth
          onPress={() => {
            hapticSelection()
            onOther()
          }}
        />
      </EnteringView>
    )
  if (previous)
    return (
      <EnteringView layout={{ gap: spacing.sm }}>
        <Text {...typography.titleMd} color={colors.onSurface}>
          {previous === 1
            ? 'Ya hay un pago con estos datos'
            : `Ya hay ${previous} pagos vinculados a una transferencia igual`}
        </Text>
        <Button
          title="Es otra transferencia"
          variant="ghost"
          fullWidth
          onPress={() => {
            hapticSelection()
            onOther()
          }}
        />
      </EnteringView>
    )
  const options = matches.map((m) => ({
    value: JSON.stringify([m.kind, m.id]),
    label: m.title,
    detail:
      m.kind === 'existing' && m.payments && m.payments.length > 1
        ? m.payments
            .map(
              (p) => `${formatSpanishDate(p.dateISO, 'short')} · ${p.title} ${formatCOP(p.amount)}`,
            )
            .join(' · ')
        : m.detail,
  }))
  const existing = matches.filter((row) => row.kind === 'existing')
  const initial = existing.length === 1 && !existing[0]?.payments ? existing[0] : undefined
  const value =
    matches.length === 1
      ? options[0]!.value
      : selected || (initial ? JSON.stringify([initial.kind, initial.id]) : '')
  const match = splitting
    ? (split.first ?? splitOptions[0])
    : matches[options.findIndex((o) => o.value === value)]
  const pocket =
    match?.kind === 'debt' ? pockets.find((p) => p.id === (origin ?? match.pocketId)) : undefined
  const payments = match?.kind === 'existing' ? match.payments : undefined
  const grouped = payments && payments.length > 1
  const mixedDates = grouped && payments.some((row) => row.dateISO !== payments[0]?.dateISO)
  return (
    <View layout={{ gap: spacing.sm }}>
      {picker}
      {splitting ? (
        <EnteringView key="split" layout={{ gap: spacing.sm }}>
          <Text
            {...typography.titleMd}
            color={colors.onSurface}
          >{`Repartir ${formatCOP(amount)}`}</Text>
          {splitOptions.map((debt) => {
            const paid = amounts.get(debt.id) ?? 0
            const remaining = debt.dueAmount - paid
            return (
              <MoneyInput
                key={debt.id}
                label={`${debt.title} · ${formatSpanishDate(debt.dueDateISO, 'short')}`}
                value={paid}
                onChangeValue={(next) => setAmounts((prev) => new Map(prev).set(debt.id, next))}
                initialEmptyIfZero
                error={paid > debt.maximum ? `Máximo ${formatCOP(debt.maximum)}` : undefined}
                hint={
                  remaining > 0
                    ? `${paid ? 'Quedan' : 'Pendiente'} ${formatCOP(remaining)}`
                    : remaining === 0
                      ? 'Cuota cubierta'
                      : `Cuota cubierta · ${formatCOP(-remaining)} adicionales`
                }
              />
            )
          })}
          {!split.invalid && !split.complete ? (
            <Text
              {...typography.bodyMd}
              color={split.left < 0 ? colors.error : colors.onSurfaceVariant}
            >
              {split.left > 0
                ? `Por repartir · ${formatCOP(split.left)}`
                : split.left < 0
                  ? `Excede la transferencia en ${formatCOP(-split.left)}`
                  : 'Asigna un monto a otra deuda para repartir.'}
            </Text>
          ) : null}
        </EnteringView>
      ) : matches.length > 1 ? (
        <EnteringView key="match-select">
          <SelectField
            label={onlyDebts ? '¿Qué deuda pagaste?' : '¿A cuál corresponde?'}
            value={value}
            options={[
              { value: '', label: onlyDebts ? 'Elegir deuda' : 'Elegir movimiento' },
              ...options,
            ]}
            onChange={(next) => {
              hapticSelection()
              select(next)
            }}
          />
        </EnteringView>
      ) : null}
      {match ? (
        <EnteringView
          key={splitting ? 'split-match' : value || 'match'}
          layout={{ gap: spacing.sm }}
        >
          {!splitting && matches.length === 1 ? (
            <Text {...typography.titleMd} color={colors.onSurface}>
              {match.title}
            </Text>
          ) : null}
          {!splitting ? (
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {[
                match.kind === 'existing'
                  ? grouped
                    ? ''
                    : 'Ya registrado'
                  : match.kind === 'scheduled'
                    ? 'Programado'
                    : match.kind === 'refund'
                      ? 'Compra original'
                      : '',
                match.detail,
                !affectsCash && match.kind !== 'existing' && match.kind !== 'debt'
                  ? 'Solo historial'
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {grouped
            ? payments.map((payment) => (
                <View
                  key={payment.entryId}
                  layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
                >
                  <View layout={{ flex: 1 }}>
                    <Text {...typography.bodyMd} color={colors.onSurface}>
                      {payment.title}
                    </Text>
                    {mixedDates ? (
                      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                        {formatSpanishDate(payment.dateISO, 'short')}
                      </Text>
                    ) : null}
                  </View>
                  <Text {...typography.bodyMd} color={colors.onSurface}>
                    {formatCOP(payment.amount)}
                  </Text>
                </View>
              ))
            : null}
          {match.kind === 'debt' ? (
            <>
              <ToggleSwitch
                value={affectsCash}
                onValueChange={onCashChange}
                label="Descontar del saldo"
              />
              {affectsCash ? (
                <SelectField
                  label="Desde"
                  value={pocket?.id ?? ''}
                  options={pockets.map((p) => ({
                    value: p.id,
                    label: pocketDisplayLabel(p),
                    detail: formatCOP(p.balance),
                  }))}
                  onChange={(next) => {
                    hapticSelection()
                    setOrigin(next)
                  }}
                />
              ) : null}
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                {!affectsCash
                  ? 'Tu saldo no cambiará.'
                  : pocket
                    ? `${formatCOP(pocket.balance)} → ${formatCOP(pocket.balance - amount)}`
                    : 'Elige un bolsillo activo.'}
              </Text>
            </>
          ) : null}
          <Button
            title={
              splitting
                ? 'Confirmar reparto'
                : match.kind === 'debt' && amount < match.dueAmount
                  ? 'Confirmar abono'
                  : actions[match.kind]
            }
            disabled={
              (splitting && !split.complete) || (match.kind === 'debt' && affectsCash && !pocket)
            }
            onPress={() =>
              onConfirm(
                match.kind === 'debt'
                  ? {
                      ...match,
                      pocketId: affectsCash && pocket ? pocket.id : match.pocketId,
                      ...(splitting ? { parts: split.parts } : {}),
                    }
                  : match,
              )
            }
            fullWidth
          />
        </EnteringView>
      ) : null}
      {splitOptions.length && !splitOnly && (onlyDebts || match?.kind === 'debt') ? (
        <Button
          title={splitting ? 'Pagar una sola deuda' : 'Repartir entre deudas'}
          variant="ghost"
          onPress={() => {
            hapticSelection()
            setSplitting(!splitting)
          }}
        />
      ) : null}
      {openDebt ? (
        <Button
          title={onlyDebts ? 'Elegir otra deuda' : 'Pagar deuda'}
          variant="ghost"
          onPress={() => {
            hapticSelection()
            openDebt()
          }}
        />
      ) : null}
      <Button
        title="Es otro movimiento"
        variant="ghost"
        fullWidth
        onPress={() => {
          hapticSelection()
          onOther()
        }}
      />
    </View>
  )
}
