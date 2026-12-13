import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { useCallback } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard } from '../../components/ui'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { pocketName } from '../../domain/pockets'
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

  const { ruleId } = route.params
  const { colors, spacing } = useTheme()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const fullYearProjection = useProjection('year')

  const rule = state.rules.find((r) => r.id === ruleId)

  const handleEdit = useCallback(() => {
    if (!rule) return
    rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id })
  }, [rootNavigation, rule])

  const onBack = () => navigation.goBack()
  if (!rule)
    return (
      <MovementPage title="Ingreso o gasto" onBack={onBack}>
        <EmptyStateCard
          title="Movimiento no encontrado"
          description="Esta regla ya no está en tu lista de ingresos y gastos."
          primaryAction={{ label: 'Volver', onPress: onBack }}
        />
      </MovementPage>
    )
  const income = rule.kind === 'income'
  const next = rule.active
    ? fullYearProjection.timelineEvents
        .filter(
          (event) =>
            event.ruleId === rule.id && !event.paid && !event.skipped && event.dateISO >= todayISO,
        )
        .slice(0, 3)
    : []
  const rows: DetailRowProps[] = [
    { label: 'Categoría', icon: 'bookmark', value: rule.category },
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
  return (
    <MovementPage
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
          <Button
            title="Editar movimiento"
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
        </>
      }
    >
      <MovementHeading title="Configuración" />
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
                      ? 'Excepción'
                      : undefined
              }
              amount={formatCOP(event.amount, { signed: true })}
            />
          ))}
        </>
      ) : null}
    </MovementPage>
  )
}
