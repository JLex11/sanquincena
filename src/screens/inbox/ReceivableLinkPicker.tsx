import { Text, View } from 'nitro-ui-renderer'
import { useMemo } from 'react'
import { Button, EnteringView, SelectField } from '../../components/ui'
import type { CollectionSplit } from '../../domain/collectionSplit'
import { formatCOP, todayISODate } from '../../domain/format'
import { groupReceivablesByDebtor } from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { CollectionSplitEditor } from '../debts/CollectionSplitEditor'

export function ExistingCollectionChoices({
  links,
  onLink,
  onOther,
}: {
  links: { debtor: string; entryIds: string[] }[]
  onLink: (ids: string[]) => void
  onOther: () => void
}) {
  const { colors, spacing, typography } = useTheme()
  return (
    <EnteringView layout={{ gap: spacing.sm }}>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        Este monto ya aparece en tus cobros de ese día. Vincularlo no cambia el saldo.
      </Text>
      {links.map((link) => (
        <Button
          key={link.entryIds.join(',')}
          title={`Vincular a ${link.debtor}`}
          onPress={() => {
            hapticSelection()
            onLink(link.entryIds)
          }}
        />
      ))}
      <Button
        title="Es otro ingreso"
        variant="ghost"
        onPress={() => {
          hapticSelection()
          onOther()
        }}
      />
    </EnteringView>
  )
}

export interface ReceivableLinkPickerProps {
  pendingReceivables: readonly Receivable[]
  amount: number
  suggestedDebtorKey?: string
  needsChoice: boolean
  selectedDebtorKey?: string
  onSelect: (debtorKey: string | undefined) => void
  split?: CollectionSplit
  onSplit: (value: CollectionSplit | undefined) => void
}

export function ReceivableLinkPicker({
  pendingReceivables,
  amount,
  suggestedDebtorKey,
  needsChoice,
  selectedDebtorKey,
  onSelect,
  split,
  onSplit,
}: ReceivableLinkPickerProps) {
  const { spacing } = useTheme()
  const groups = useMemo(
    () =>
      groupReceivablesByDebtor(pendingReceivables, todayISODate()).filter(
        (group) => group.pendingTotal > 0,
      ),
    [pendingReceivables],
  )
  if (!groups.length) return null
  const selected = groups.find((group) => group.key === selectedDebtorKey)
  const suggested = groups.find((group) => group.key === suggestedDebtorKey)
  const options = groups.map((group) => ({
    label: `Cobro de ${group.debtor}`,
    value: group.key,
    detail: `${formatCOP(group.pendingTotal)} · ${group.pendingReceivables.length === 1 ? group.pendingReceivables[0]!.title : `${group.pendingReceivables.length} cuentas`}`,
  }))
  if (needsChoice && suggested) {
    return (
      <EnteringView key={suggested.key} layout={{ gap: spacing.sm }}>
        <Button
          fullWidth
          title={`Cobro de ${suggested.debtor}`}
          variant="tonal"
          onPress={() => {
            hapticSelection()
            onSelect(suggested.key)
          }}
        />
        <Button
          fullWidth
          title="Ingreso aparte"
          variant="secondary"
          onPress={() => {
            hapticSelection()
            onSelect(undefined)
          }}
        />
        {groups.length > 1 ? (
          <SelectField
            label="Otra persona"
            value=""
            options={[
              { value: '', label: 'Elegir' },
              ...options.filter((option) => option.value !== suggested.key),
            ]}
            onChange={(key) => {
              if (!key) return
              hapticSelection()
              onSelect(key)
            }}
          />
        ) : null}
      </EnteringView>
    )
  }
  return (
    <View layout={{ gap: spacing.xs }}>
      <SelectField
        label="Registrar como"
        value={selected?.key ?? ''}
        options={[{ label: 'Ingreso aparte', value: '', detail: 'Sin vincular' }, ...options]}
        onChange={(key) => {
          hapticSelection()
          onSelect(key || undefined)
        }}
      />
      {selected ? (
        <EnteringView key={selected.key}>
          <CollectionSplitEditor
            key={selected.key}
            receivables={selected.pendingReceivables}
            amount={amount}
            value={split}
            onChange={onSplit}
          />
        </EnteringView>
      ) : null}
    </View>
  )
}
