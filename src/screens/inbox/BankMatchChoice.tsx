import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, SelectField } from '../../components/ui'
import { type BankMatch, bankMatches } from '../../domain/inbox/bankResolution'
import type { TransactionObservation } from '../../domain/inbox/types'
import { useFinancialState } from '../../state/financialSelectors'
import { registeredCollectionIds } from '../../state/movementRegistry'
import { useTheme } from '../../theme/tokens'

export function useBankChoices(
  obs: TransactionObservation | undefined,
  source: string | null | undefined,
  affectsCash: boolean,
  duplicate: boolean,
) {
  const state = useFinancialState()
  const [dismissed, setDismissed] = useState<string>()
  const scope = JSON.stringify([
    source,
    obs?.occurredAtISO,
    obs?.amount,
    obs?.type,
    obs?.merchant,
    obs?.payer,
    obs?.direction,
  ])
  const matches =
    obs && scope !== dismissed
      ? bankMatches(state, obs, registeredCollectionIds()).filter(
          (row) =>
            (!duplicate || row.kind === 'existing') && (affectsCash || row.kind !== 'transfer'),
        )
      : []
  return matches.length
    ? { matches, affectsCash, onOther: () => setDismissed(scope), scope }
    : undefined
}

const actions = {
  existing: 'Vincular sin cambiar el saldo',
  scheduled: 'Confirmar movimiento',
  refund: 'Aplicar devolución',
  transfer: 'Registrar transferencia',
}
export function BankMatchChoice({
  matches,
  onOther,
  onConfirm,
  affectsCash,
}: {
  matches: BankMatch[]
  onOther: () => void
  onConfirm: (match: BankMatch) => void
  affectsCash: boolean
}) {
  const { colors, spacing, typography } = useTheme()
  const [selected, select] = useState('')
  const options = matches.map((m) => ({
    value: JSON.stringify([m.kind, m.id]),
    label: m.title,
    detail: m.detail,
  }))
  const match =
    matches.length === 1 ? matches[0] : matches[options.findIndex((o) => o.value === selected)]
  return (
    <View layout={{ gap: spacing.sm }}>
      {matches.length > 1 ? (
        <SelectField
          label="¿A cuál corresponde?"
          value={selected}
          options={[{ value: '', label: 'Elegir movimiento' }, ...options]}
          onChange={select}
        />
      ) : null}
      {match ? (
        <>
          {matches.length === 1 ? (
            <Text {...typography.titleMd} color={colors.onSurface}>
              {match.title}
            </Text>
          ) : null}
          <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
            {[
              match.kind === 'existing'
                ? 'Ya registrado'
                : match.kind === 'scheduled'
                  ? 'Programado'
                  : match.kind === 'refund'
                    ? 'Compra original'
                    : '',
              match.detail,
              !affectsCash && match.kind !== 'existing' ? 'Solo historial' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          <Button title={actions[match.kind]} onPress={() => onConfirm(match)} fullWidth />
        </>
      ) : null}
      <Button title="Es otro movimiento" variant="ghost" fullWidth onPress={onOther} />
    </View>
  )
}
