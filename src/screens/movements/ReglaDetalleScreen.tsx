import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useCallback } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard } from '../../components/ui'
import { AdaptiveListDetail, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { movementIcon } from '../../components/ui/TabSurface'
import { expenseCategory, UNCATEGORIZED } from '../../domain/expenseCategory'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { pocketName } from '../../domain/pockets'
import { editableRecording } from '../../domain/recordedEdit'
import type {
  PlataStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialState, useProjection, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  DetailRow,
  type DetailRowProps,
  MovementAmount,
  MovementHeading,
  MovementPage,
  MovementRow,
} from './MovementPresentation'
import { RuleRow } from './MovimientosYBolsillosScreen'

export interface ReglaDetalleScreenProps {
  navigation?: StackNavigationProp<PlataStackParamList, 'ReglaDetalle'>
  route?: ScreenRouteProp<PlataStackParamList, 'ReglaDetalle'>
}

export function ReglaDetalleScreen({
  navigation: propNavigation,
  route: propRoute,
}: ReglaDetalleScreenProps) {
  const hookNavigation = useNavigation<StackNavigationProp<PlataStackParamList, 'ReglaDetalle'>>()
  const hookRoute = useRoute<ScreenRouteProp<PlataStackParamList, 'ReglaDetalle'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { ruleId, filter } = route.params
  const { colors, spacing, typography } = useTheme()
  const layout = useAdaptiveLayout()
  const insets = useSafeAreaInsets()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const fullYearProjection = useProjection('year')

  const rule = state.rules.find((r) => r.id === ruleId)

  const handleEdit = useCallback(() => {
    if (!rule) return
    rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id })
  }, [rootNavigation, rule])

  const onBack = () => navigation.goBack()
  const selectRule = useCallback(
    (nextId: string) => {
      if (nextId !== ruleId) navigation.setParams({ ruleId: nextId })
    },
    [navigation, ruleId],
  )
  const showDetail = (detail: React.ReactNode) => (
    <AdaptiveListDetail
      focusDetail
      list={
        layout.supportsTwoPanes ? (
          <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
            <ScrollViewContent
              layout={{
                paddingTop: insets.top + spacing.lg,
                paddingBottom: insets.bottom + spacing.lg,
              }}
            >
              <Text
                {...typography.titleLg}
                color={colors.onSurface}
                layout={{ marginHorizontal: spacing.pageMargin, marginBottom: spacing.lg }}
              >
                {filter === 'income'
                  ? 'Ingresos'
                  : filter === 'expense'
                    ? 'Gastos'
                    : 'Ingresos y gastos'}
              </Text>
              {state.rules
                .filter((entry) => !filter || filter === 'all' || entry.kind === filter)
                .map((entry) => (
                  <View
                    key={entry.id}
                    style={{
                      background: entry.id === ruleId ? colors.primaryContainer : colors.canvas,
                    }}
                  >
                    <RuleRow
                      rule={entry}
                      pocketLabel={pocketName(state, entry.pocketId)}
                      onOpen={selectRule}
                    />
                  </View>
                ))}
            </ScrollViewContent>
          </ScrollView>
        ) : null
      }
      detail={detail}
    />
  )
  if (!rule)
    return showDetail(
      <MovementPage title="Ingreso o gasto" onBack={onBack}>
        <EmptyStateCard
          title="Movimiento no encontrado"
          description="Esta regla ya no está en tu lista de ingresos y gastos."
          primaryAction={{ label: 'Volver', onPress: onBack }}
        />
      </MovementPage>,
    )
  const income = rule.kind === 'income'
  const key = `${rule.id}:${rule.startDateISO}`
  const recorded =
    rule.frequency === 'once' &&
    Boolean(state.paidOccurrenceKeys[key] || state.paidOccurrencePartials?.[key]?.length)
  const canEdit = !recorded || !!editableRecording(state, key)
  const next = rule.active
    ? fullYearProjection.timelineEvents
        .filter(
          (event) =>
            event.ruleId === rule.id && !event.paid && !event.skipped && event.dateISO >= todayISO,
        )
        .slice(0, 3)
    : []
  const rows: DetailRowProps[] = [
    {
      label: 'Categoría',
      icon: 'bookmark',
      value: income ? rule.category || UNCATEGORIZED : expenseCategory(rule.category),
    },
    { label: 'Bolsillo', icon: 'wallet', value: pocketName(state, rule.pocketId) },
    {
      label: rule.frequency === 'once' ? 'Fecha' : 'Inicio',
      value: formatSpanishDate(rule.startDateISO),
    },
  ]
  if (rule.frequency !== 'once' || rule.endDateISO)
    rows.push({
      label: 'Fin',
      icon: 'calendarCheck',
      value: rule.endDateISO ? formatSpanishDate(rule.endDateISO) : 'Sin fecha límite',
    })
  return showDetail(
    <MovementPage
      key={ruleId}
      title="Ingreso o gasto"
      onBack={onBack}
      hero={
        <>
          <MovementAmount
            label={rule.title}
            icon={movementIcon(rule.title, rule.category, income ? 'in' : 'out')}
            amount={formatCOP(rule.amount)}
            color={colors.onSurface}
            description={`${income ? 'Ingreso' : 'Gasto'} · ${describeRuleSchedule(rule)}${rule.active ? '' : ' · Inactivo'}`}
          />
          {canEdit ? (
            <Button
              title={
                income
                  ? !recorded && /^(salario|sueldo)$/i.test(rule.title)
                    ? 'Editar salario'
                    : 'Editar ingreso'
                  : 'Editar gasto'
              }
              leftIcon={
                <Icon
                  name="edit"
                  layout={{ width: 18, height: 18 }}
                  resizeMode="contain"
                  style={{ tintColor: colors.onPrimary }}
                />
              }
              fullWidth
              onPress={handleEdit}
            />
          ) : null}
        </>
      }
    >
      <MovementHeading title={recorded ? 'Desglose' : 'Configuración'} />
      {rows.map((row) => (
        <DetailRow key={row.label} {...row} />
      ))}
      {next.length > 0 ? (
        <>
          <View
            style={{ background: colors.outlineVariant }}
            layout={{ height: 1, marginBottom: spacing.xl }}
          />
          <MovementHeading title={income ? 'Próximos ingresos' : 'Próximos pagos'} />
          {next.map((event) => (
            <MovementRow
              key={event.key}
              icon="calendar"
              title={formatSpanishDate(event.scheduledDateISO)}
              subtitle={
                event.scheduledDateISO < todayISO
                  ? 'Vencido'
                  : event.scheduledDateISO === todayISO
                    ? 'Hoy'
                    : event.isException
                      ? 'Solo esta vez'
                      : undefined
              }
              amount={formatCOP(event.amount, { signed: true })}
              onPress={() => navigation.navigate('MovimientoDetalle', { occurrenceKey: event.key })}
            />
          ))}
        </>
      ) : null}
    </MovementPage>,
  )
}
