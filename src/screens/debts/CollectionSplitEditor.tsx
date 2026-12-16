import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Button, EnteringView, InlineNotice, ToggleSwitch } from '../../components/ui'
import { type CollectionSplit, isCompleteSplit, suggestSplit } from '../../domain/collectionSplit'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { receivableRemainingAmount } from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { useTheme } from '../../theme/tokens'

export { isCompleteSplit }

interface CollectionSplitEditorProps {
  receivables: readonly Receivable[]
  amount: number
  value: CollectionSplit | undefined
  onChange: (value: CollectionSplit | undefined) => void
}

export function CollectionSplitEditor({
  receivables,
  amount,
  value,
  onChange,
}: CollectionSplitEditorProps) {
  const { colors, spacing, typography } = useTheme()
  const [reviewing, setReviewing] = useState(false)
  const pending = receivables.filter((row) => receivableRemainingAmount(row) > 0)
  if (!pending.length || amount <= 0) return null
  const allocations = value?.allocations ?? []
  const amounts = new Map(allocations.map((row) => [row.receivableId, row.amount]))
  const applied = allocations.reduce((sum, row) => sum + row.amount, 0)
  const total = pending.reduce((sum, row) => sum + receivableRemainingAmount(row), 0)
  const difference = amount - applied
  const excess =
    amount > total && pending.every((row) => amounts.get(row.id) === receivableRemainingAmount(row))
  const complete = isCompleteSplit(pending, amount, value)
  const expanded = reviewing || (!complete && !excess)
  const single = pending.find((row) => amounts.has(row.id))
  const description =
    allocations.length === 1 && single ? single.title : `${allocations.length} cuentas`
  const remainingMessage =
    difference > 0
      ? `Por repartir · ${formatCOP(difference)}`
      : difference < 0
        ? `Excede el pago en ${formatCOP(-difference)}`
        : 'Revisa los importes asignados'
  function assign(id: string, next: number) {
    setReviewing(true)
    const updated = allocations.filter((row) => row.receivableId !== id)
    if (next > 0) updated.push({ receivableId: id, amount: next })
    // A change in distribution invalidates a previously accepted surplus.
    onChange({ allocations: updated })
  }
  return (
    <View layout={{ gap: spacing.sm }}>
      {expanded ? (
        <EnteringView key="split-expanded" layout={{ gap: spacing.sm }}>
          {pending.map((row) => {
            const remaining = receivableRemainingAmount(row)
            const assigned = amounts.get(row.id) ?? 0
            return (
              <MoneyInput
                key={row.id}
                label={`${row.title} · ${formatSpanishDate(row.expectedDateISO, 'short')} · ${formatCOP(remaining)} pendientes`}
                value={assigned}
                initialEmptyIfZero
                onChangeValue={(next) => assign(row.id, next)}
                error={assigned > remaining ? `Máximo ${formatCOP(remaining)}` : undefined}
              />
            )
          })}
          {!excess && !complete ? (
            <InlineNotice message={remainingMessage} tone={difference < 0 ? 'error' : 'neutral'} />
          ) : null}
        </EnteringView>
      ) : (
        <EnteringView key="split-summary">
          <Text {...typography.bodyMd} color={colors.onSurface}>
            {description} ·{' '}
            {applied === total
              ? 'Quedará al día'
              : `Quedarán ${formatCOP(total - applied)} por cobrar`}
          </Text>
        </EnteringView>
      )}
      {excess ? (
        <EnteringView key="split-excess">
          <ToggleSwitch
            label={`Registrar ${formatCOP(difference)} como ingreso extra`}
            value={value?.extraIncome === difference}
            onValueChange={(accept) =>
              onChange(accept ? { allocations, extraIncome: difference } : { allocations })
            }
          />
        </EnteringView>
      ) : null}
      {pending.length > 1 ? (
        !expanded || complete ? (
          <Button
            variant="ghost"
            size="sm"
            layout={{ minHeight: 44 }}
            title={expanded ? 'Ocultar reparto' : 'Revisar reparto'}
            onPress={() => setReviewing(!expanded)}
          />
        ) : reviewing && suggestSplit(pending, amount) ? (
          <Button
            variant="ghost"
            size="sm"
            layout={{ minHeight: 44 }}
            title="Restablecer reparto"
            onPress={() => {
              onChange(suggestSplit(pending, amount))
              setReviewing(false)
            }}
          />
        ) : null
      ) : null}
    </View>
  )
}
