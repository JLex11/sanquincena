import { View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { formatCOP } from '../../domain/format'
import { paymentPocket, pocketDisplayLabel } from '../../domain/pockets'
import { usePocketAvailability } from '../../state/financialSelectors'
import { MovementRow } from '../movements/MovementPresentation'
import { pocketFunding } from './pocketFunding'

export { paymentPocket }

export function PaymentPocket({
  occurrenceKey,
  payment,
  onSelect,
}: {
  occurrenceKey: string
  payment: ReturnType<typeof paymentPocket>
  onSelect: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const { pocket, impact, options, canChoose } = payment
  const availability = usePocketAvailability()
  const amount = impact ? impact.before - impact.after : 0
  const funding = (id: string) => pocketFunding(availability.get(id), amount, occurrenceKey)
  const alternative =
    canChoose && impact?.overdrawn && !expanded
      ? options.find((option) => option.id !== pocket?.id && funding(option.id).covered)
      : undefined
  const preview = impact ? `${formatCOP(impact.before)} → ${formatCOP(impact.after)}` : undefined
  const warning = pocket && !impact?.overdrawn ? funding(pocket.id).warning : undefined
  return (
    <View>
      <MovementRow
        icon="wallet"
        title={pocket ? `Desde ${pocketDisplayLabel(pocket)}` : 'Bolsillo no disponible'}
        subtitle={warning ? `${preview} · ${warning}` : preview}
        onPress={canChoose ? () => setExpanded(!expanded) : undefined}
      />
      {alternative ? (
        <MovementRow
          icon="wallet"
          title={`Usar ${pocketDisplayLabel(alternative)}`}
          subtitle={`${formatCOP(alternative.balance)} → ${formatCOP(alternative.balance - amount)}`}
          onPress={() => onSelect(alternative.id)}
        />
      ) : null}
      {canChoose && expanded
        ? options.map((option) => (
            <MovementRow
              key={option.id}
              icon={option.id === pocket?.id ? 'checkCircle' : 'wallet'}
              title={pocketDisplayLabel(option)}
              subtitle={[formatCOP(option.balance), funding(option.id).warning]
                .filter(Boolean)
                .join(' · ')}
              onPress={() => {
                onSelect(option.id)
                setExpanded(false)
              }}
            />
          ))
        : null}
    </View>
  )
}
