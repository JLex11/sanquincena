import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { Button, SelectField, TextField } from '../../components/ui'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import type { HoyStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState, useProjection, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementAmount, MovementPage, MovementRow } from '../movements/MovementPresentation'
import { filterHistory, movementHistory } from './movementHistory'

const PAGE_SIZE = 30

export function HistorialScreen() {
  const navigation = useNavigation<StackNavigationProp<HoyStackParamList, 'Historial'>>()
  const state = useFinancialState()
  const today = useTodayISO()
  const { timelineEvents } = useProjection('year')
  const { colors, spacing, typography } = useTheme()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const history = useMemo(
    () => movementHistory(state, today, timelineEvents),
    [state, today, timelineEvents],
  )
  const [selection, setSelection] = useState(
    () => history.rows[0]?.date.slice(0, 7) ?? today.slice(0, 7),
  )
  const month =
    selection === 'all' || history.months.includes(selection) ? selection : today.slice(0, 7)
  const options = history.months.map((value) => ({
    value,
    label: formatSpanishDate(`${value}-01`, 'monthYear'),
  }))
  options.push({ value: 'all', label: 'Todos los meses' })
  const { rows, expenses, income } = useMemo(
    () => filterHistory(history, month, query),
    [history, month, query],
  )
  return (
    <MovementPage
      standalone
      title="Historial"
      onBack={() => navigation.goBack()}
      hero={
        <>
          {history.months.length > 1 ? (
            <SelectField
              label="Período"
              value={month}
              options={options}
              onChange={(value) => {
                setSelection(value)
                setLimit(PAGE_SIZE)
              }}
            />
          ) : null}
          <MovementAmount
            label={
              query.trim()
                ? 'Gastos encontrados'
                : history.months.length === 1
                  ? 'Gastos de este mes'
                  : 'Gastos'
            }
            amount={formatCOP(expenses)}
            color={colors.onSurface}
            description={`Ingresos · ${formatCOP(income)}`}
          />
        </>
      }
    >
      <View layout={{ gap: spacing.md }}>
        <TextField
          value={query}
          syncFromProp={false}
          placeholder="Buscar por nombre, categoría o bolsillo"
          accessibilityLabel="Buscar en el historial"
          onChangeText={(value) => {
            setQuery(value)
            setLimit(PAGE_SIZE)
          }}
        />
        {rows.length === 0 ? (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {query.trim()
              ? 'Sin coincidencias en este período.'
              : 'Todavía no hay movimientos en este período.'}
          </Text>
        ) : null}
        {rows.slice(0, limit).map((row) => {
          const key = row.occurrenceKey
          const date = formatSpanishDate(row.date, month === 'all' ? 'medium' : 'short')
          return (
            <MovementRow
              key={row.id}
              icon={movementIcon(row.title, row.category, row.amount > 0 ? 'in' : 'out')}
              title={row.title}
              subtitle={[date, row.category, row.account].filter(Boolean).join(' · ')}
              amount={formatCOP(row.amount, { signed: true })}
              onPress={
                key
                  ? () => navigation.navigate('MovimientoDetalle', { occurrenceKey: key })
                  : undefined
              }
            />
          )
        })}
        {rows.length > limit ? (
          <Button title="Ver más" variant="ghost" onPress={() => setLimit(limit + PAGE_SIZE)} />
        ) : null}
      </View>
    </MovementPage>
  )
}
