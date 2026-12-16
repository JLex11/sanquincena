import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import {
  Button,
  EmptyStateCard,
  EnteringView,
  FLOATING_HEADER_BAR_HEIGHT,
  FloatingIconButton,
  SegmentedControl,
  SelectField,
  TextField,
} from '../../components/ui'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { paymentDuplicates } from '../../domain/paymentDuplicates'
import type {
  HoyStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialState,
  usePayCycle,
  useProjection,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  DetailRow,
  MovementAmount,
  MovementPage,
  MovementRow,
} from '../movements/MovementPresentation'
import { historyPeriods, spendingCategories } from './historyPeriods'
import { duplicateGroups, filterHistory, movementHistory } from './movementHistory'

const PAGE_SIZE = 30
const views = [
  { value: 'list', label: 'Lista' },
  { value: 'categories', label: 'Categorías' },
] as const

export function HistorialScreen() {
  const navigation = useNavigation<StackNavigationProp<HoyStackParamList, 'Historial'>>()
  const root = useNavigation<StackNavigationProp<RootStackParamList>>()
  const openAccount = (receivableId: string) =>
    root.navigate('PorCobrarCuentaSheet', { receivableId })
  const state = useFinancialState()
  const today = useTodayISO()
  const cycle = usePayCycle()
  const { timelineEvents } = useProjection('year')
  const { colors, spacing, typography, fontScale } = useTheme()
  const input = useRef<TextInputRef | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [expandedId, setExpandedId] = useState<string>()
  const [view, setView] = useState<'list' | 'categories'>('list')
  const [category, setCategory] = useState<string>()
  const [review, setReview] = useState(false)
  const history = useMemo(
    () => movementHistory(state, today, timelineEvents),
    [state, today, timelineEvents],
  )
  const periods = useMemo(() => historyPeriods(cycle, today), [cycle, today])
  const route = useRoute<ScreenRouteProp<HoyStackParamList, 'Historial'>>()
  const [selection, setSelection] = useState<string>(
    () =>
      route.params?.initialPeriod ??
      periods[0]?.value ??
      history.rows[0]?.date.slice(0, 7) ??
      today.slice(0, 7),
  )
  const period = periods.find((item) => item.value === selection)
  const selectedPeriod =
    period || selection === 'all' || history.months.includes(selection)
      ? selection
      : today.slice(0, 7)
  const options = [
    ...periods,
    ...history.months.map((value) => ({
      value,
      label: formatSpanishDate(`${value}-01`, 'monthYear'),
    })),
  ]
  if (history.months.length > 1) options.push({ value: 'all', label: 'Todos los meses' })
  const { rows, expenses, income, outside } = useMemo(
    () => filterHistory(history, period?.range ?? selectedPeriod, query),
    [history, selectedPeriod, period, query],
  )
  const duplicates = useMemo(() => paymentDuplicates(state, today), [state, today])
  const groups = useMemo(() => duplicateGroups(rows, duplicates), [rows, duplicates])
  const categories = useMemo(() => spendingCategories(rows), [rows])
  const selected = view === 'categories' && categories.find((item) => item.category === category)
  const visible = selected
    ? rows.filter((row) => row.category === category && row.economicAmount < 0)
    : rows
  const reviewing = review && groups.length > 0
  const onlyIncome = !expenses && income > 0
  const byCategory = view === 'categories' && expenses > 0
  const resetList = () => {
    setLimit(PAGE_SIZE)
    setCategory(undefined)
    setReview(false)
    setExpandedId(undefined)
  }
  const choosePeriod = (value: string) => {
    setSelection(value)
    resetList()
  }
  return (
    <MovementPage
      standalone
      title="Historial"
      onBack={() => navigation.goBack()}
      hero={
        <>
          {options.length > 1 ? (
            <SelectField
              icon={fontScale > 1.2 ? 'calendar' : undefined}
              label="Período"
              value={selectedPeriod}
              options={options}
              onChange={choosePeriod}
            />
          ) : null}
          <MovementAmount
            label={
              selected
                ? selected.category
                : onlyIncome
                  ? 'Ingresos'
                  : reviewing
                    ? 'Gastos del período'
                    : query.trim()
                      ? 'Gastos encontrados'
                      : options.length === 1
                        ? 'Gastos de este mes'
                        : 'Gastos'
            }
            amount={formatCOP(selected ? selected.amount : onlyIncome ? income : expenses)}
            color={colors.onSurface}
            description={
              selected
                ? `de ${formatCOP(expenses)} en gastos`
                : onlyIncome
                  ? undefined
                  : `Ingresos · ${formatCOP(income)}`
            }
          />
        </>
      }
    >
      <View layout={{ gap: spacing.md }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <TextField
            layout={{ flex: 1 }}
            inputRef={input}
            value={query}
            syncFromProp={false}
            placeholder="Nombre o monto"
            accessibilityLabel="Buscar en el historial"
            onChangeText={(value) => {
              setQuery(value)
              resetList()
            }}
          />
          <View
            layout={{
              width: FLOATING_HEADER_BAR_HEIGHT,
              height: FLOATING_HEADER_BAR_HEIGHT,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {query ? (
              <FloatingIconButton
                icon="close"
                accessibilityLabel="Limpiar búsqueda"
                onPress={() => {
                  input.current?.setText('')
                  setQuery('')
                  resetList()
                }}
              />
            ) : null}
          </View>
        </View>
        {expenses > 0 ? (
          <SegmentedControl
            fullWidth
            options={views}
            value={view}
            onChange={(value) => {
              setView(value)
              resetList()
            }}
          />
        ) : null}
        {rows.length === 0 ? (
          <EmptyStateCard
            title={
              query.trim()
                ? 'Sin coincidencias en este período.'
                : 'Todavía no hay movimientos en este período.'
            }
            description={
              query.trim()
                ? 'Prueba con otro nombre o monto, o busca en todos los meses.'
                : 'Los movimientos que registres aparecerán aquí.'
            }
          />
        ) : null}
        {outside > 0 ? (
          <Button
            variant="ghost"
            fullWidth
            title={`Buscar en todo (+${outside})`}
            onPress={() => choosePeriod(history.months.length > 1 ? 'all' : history.months[0]!)}
          />
        ) : null}
        {!byCategory && groups.length ? (
          <MovementRow
            title={reviewing ? 'Ver todos los movimientos' : 'Posibles duplicados'}
            icon={reviewing ? 'clock' : 'repeat'}
            subtitle={
              reviewing
                ? undefined
                : groups.length === 1
                  ? `${groups[0]![0]!.title} · ${groups[0]!.length} registros`
                  : `${groups.length} grupos para revisar`
            }
            onPress={() => {
              setReview(!reviewing)
              setLimit(PAGE_SIZE)
            }}
          />
        ) : null}
        {reviewing ? (
          groups.slice(0, limit).map((group) => {
            const first = group[0]!
            return (
              <View key={first.id}>
                <Text {...typography.titleMd} color={colors.onSurface}>
                  {first.title}
                </Text>
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {formatSpanishDate(first.date)} · {first.account}
                </Text>
                {group.map((row, index) => (
                  <MovementRow
                    key={row.id}
                    icon="receipt"
                    title={row.category}
                    subtitle={
                      row.recurring
                        ? 'Pago programado'
                        : index === 0
                          ? 'Registro más reciente'
                          : index === group.length - 1
                            ? 'Primer registro'
                            : `Registro ${group.length - index}`
                    }
                    amount={formatCOP(row.amount, { signed: true })}
                    onPress={() =>
                      navigation.navigate('MovimientoDetalle', {
                        occurrenceKey: row.occurrenceKey!,
                      })
                    }
                  />
                ))}
              </View>
            )
          })
        ) : byCategory && !selected ? (
          categories.map((item) => (
            <MovementRow
              key={item.category}
              icon={movementIcon('', item.category, 'out')}
              title={item.category}
              amount={formatCOP(item.amount)}
              onPress={() => {
                setCategory(item.category)
                setLimit(PAGE_SIZE)
              }}
            />
          ))
        ) : (
          <>
            {selected ? (
              <Button variant="ghost" fullWidth title="Todas las categorías" onPress={resetList} />
            ) : null}
            {visible.slice(0, limit).map((row) => {
              const key = row.occurrenceKey
              const accountId = row.receivableId
              const groupId = row.debtGroupId
              const date = formatSpanishDate(
                row.date,
                selectedPeriod === 'all' ? 'medium' : 'short',
              )
              const expanded = expandedId === row.id
              const detail =
                groupId || row.breakdown
                  ? expanded && row.breakdown
                    ? 'Ocultar reparto'
                    : 'Ver reparto'
                  : row.category
              const movement = (
                <MovementRow
                  key={row.id}
                  icon={movementIcon(row.title, row.category, row.amount > 0 ? 'in' : 'out')}
                  title={row.title}
                  subtitle={[date, detail, row.account].filter(Boolean).join(' · ')}
                  amount={formatCOP(row.refund ?? row.amount, { signed: true })}
                  onPress={
                    groupId
                      ? () => root.navigate('RepartoDeudaSheet', { groupId })
                      : row.breakdown
                        ? () => setExpandedId(expanded ? undefined : row.id)
                        : accountId
                          ? () => openAccount(accountId)
                          : key
                            ? () => navigation.navigate('MovimientoDetalle', { occurrenceKey: key })
                            : undefined
                  }
                />
              )
              if (!row.breakdown) return movement
              return (
                <View key={row.id}>
                  {movement}
                  {expanded ? (
                    <EnteringView layout={{ paddingLeft: spacing.lg }}>
                      {row.breakdown.map((part) => {
                        const id = part.receivableId
                        return id ? (
                          <MovementRow
                            key={part.id}
                            icon="loan"
                            title={part.title}
                            amount={formatCOP(part.amount)}
                            onPress={() => openAccount(id)}
                          />
                        ) : (
                          <DetailRow
                            key={part.id}
                            label={part.title}
                            value={formatCOP(part.amount)}
                            tabular
                          />
                        )
                      })}
                    </EnteringView>
                  ) : null}
                </View>
              )
            })}
          </>
        )}
        {(reviewing ? groups.length : byCategory && !selected ? 0 : visible.length) > limit ? (
          <Button title="Ver más" variant="ghost" onPress={() => setLimit(limit + PAGE_SIZE)} />
        ) : null}
      </View>
    </MovementPage>
  )
}
