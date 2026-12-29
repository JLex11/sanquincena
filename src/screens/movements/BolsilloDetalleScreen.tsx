import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useMemo, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EmptyStateCard } from '../../components/ui'
import { movementIcon } from '../../components/ui/TabSurface'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { isOperatingPocket, maskedPocketAccountRef } from '../../domain/pockets'
import type {
  PlataStackParamList,
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useExperience,
  useFinancialState,
  usePocketAvailability,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import {
  DetailRow,
  type DetailRowProps,
  MovementAmount,
  MovementHeading,
  MovementPage,
  MovementRow,
} from './MovementPresentation'
import { PocketQrViewerButton } from './PocketQrSection'

const MAX_PREVIEW_ITEMS = 5

export interface BolsilloDetalleScreenProps {
  navigation?: StackNavigationProp<PlataStackParamList, 'BolsilloDetalle'>
  route?: ScreenRouteProp<PlataStackParamList, 'BolsilloDetalle'>
}

export function BolsilloDetalleScreen({
  navigation: propNavigation,
  route: propRoute,
}: BolsilloDetalleScreenProps) {
  const hookNavigation =
    useNavigation<StackNavigationProp<PlataStackParamList, 'BolsilloDetalle'>>()
  const hookRoute = useRoute<ScreenRouteProp<PlataStackParamList, 'BolsilloDetalle'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const navigation = propNavigation ?? hookNavigation
  const route = propRoute ?? hookRoute

  const { pocketId } = route.params
  const { colors, spacing, typography } = useTheme()
  const state = useFinancialState()
  const availability = usePocketAvailability()
  const showRate = useExperience() === 'advanced'
  const [ruleLimit, setRuleLimit] = useState(MAX_PREVIEW_ITEMS)
  const [entryLimit, setEntryLimit] = useState(MAX_PREVIEW_ITEMS)

  const pocket = state.pockets.find((item) => item.id === pocketId && item.archived !== true)
  const onBack = useCallback(() => navigation.goBack(), [navigation])

  const linkedGoals = useMemo(
    () =>
      pocket
        ? (state.goals ?? []).filter(
            (goal) => goal.pocketId === pocket.id && goal.status === 'active',
          )
        : [],
    [pocket, state.goals],
  )

  const linkedRules = useMemo(
    () =>
      pocket
        ? state.rules.filter((rule) => {
            if (!rule.active || rule.pocketId !== pocket.id) return false
            if (rule.frequency === 'once') {
              const key = `${rule.id}:${rule.startDateISO}`
              if (state.paidOccurrenceKeys[key]) return false
            }
            return true
          })
        : [],
    [pocket, state.paidOccurrenceKeys, state.rules],
  )

  const recentEntries = useMemo(() => {
    if (!pocket) return []
    return (state.ledger ?? [])
      .filter((entry) => entry.pocketDeltas[pocket.id] !== undefined)
      .sort((a, b) => b.effectiveDateISO.localeCompare(a.effectiveDateISO))
  }, [pocket, state.ledger])

  if (!pocket) {
    return (
      <MovementPage title="Bolsillo" onBack={onBack}>
        <EmptyStateCard
          title="Bolsillo no encontrado"
          description="Este bolsillo ya no está activo."
          primaryAction={{ label: 'Volver', onPress: onBack }}
        />
      </MovementPage>
    )
  }

  const operating = isOperatingPocket(pocket)
  const negative = pocket.balance < 0
  const row = availability.get(pocket.id)
  const masked = maskedPocketAccountRef(pocket)
  const rateText =
    showRate && !operating && pocket.rateEA > 0
      ? `${Number((pocket.rateEA * 100).toFixed(2))}% E.A.`
      : undefined
  const estimatedAnnualYield =
    !operating && pocket.balance > 0 && pocket.rateEA > 0
      ? Math.round(pocket.balance * pocket.rateEA)
      : null

  const description = [operating ? 'Uso diario' : 'Personal', rateText, masked]
    .filter(Boolean)
    .join(' · ')

  const detailRows: DetailRowProps[] = []
  if (row && row.remaining !== pocket.balance) {
    detailRows.push({
      label: 'Disponible real',
      icon: 'wallet',
      value: formatCOP(row.remaining),
      tabular: true,
    })
  }
  if (row && row.committed > 0) {
    detailRows.push({
      label: 'Comprometido en pagos',
      icon: 'calendar',
      value: formatCOP(row.committed),
      tabular: true,
    })
  }
  if (row && row.goalReserved > 0) {
    detailRows.push({
      label: 'Reservado para metas',
      icon: 'target',
      value: formatCOP(row.goalReserved),
      tabular: true,
    })
  }
  if (rateText) {
    detailRows.push({
      label: 'Rendimiento anual',
      icon: 'trendUp',
      value: rateText,
      tabular: true,
    })
  }
  if (showRate && estimatedAnnualYield !== null && estimatedAnnualYield > 0) {
    detailRows.push({
      label: 'Estimado en un año',
      icon: 'sparkle',
      value: formatCOP(estimatedAnnualYield, { signed: true }),
      tabular: true,
    })
  }
  if (masked) {
    detailRows.push({
      label: 'Cuenta o llave',
      icon: 'bank',
      value: masked,
    })
  }

  const hasQr = Boolean(pocket.qrFileName)
  const hasGoalsAbove = detailRows.length > 0 || hasQr
  const hasRulesAbove = hasGoalsAbove || linkedGoals.length > 0
  const hasRecentAbove = hasRulesAbove || linkedRules.length > 0
  const isEmpty = !hasRecentAbove && recentEntries.length === 0

  return (
    <MovementPage
      title="Bolsillo"
      onBack={onBack}
      headerActions={{
        menuAccessibilityLabel: 'Opciones del bolsillo',
        items: [
          {
            id: 'adjust',
            label: 'Ajustar saldo',
            icon: 'sliders',
            onPress: () => navigation.navigate('AjustarSaldoSheet', { pocketId: pocket.id }),
          },
          {
            id: 'edit',
            label: 'Editar bolsillo',
            icon: 'edit',
            onPress: () => navigation.navigate('ConfigurarBolsilloSheet', { pocketId: pocket.id }),
          },
        ],
      }}
      hero={
        <>
          <MovementAmount
            label={pocket.name}
            icon={operating ? 'wallet' : 'piggyBank'}
            amount={formatCOP(pocket.balance)}
            color={negative ? colors.error : colors.onSurface}
            description={description}
          />
          <Button
            title="Transferir"
            fullWidth
            leftIcon={
              <Icon
                name="transfer"
                layout={{ width: 18, height: 18 }}
                resizeMode="contain"
                style={{ tintColor: colors.onPrimary }}
              />
            }
            onPress={() =>
              navigation.navigate('TransferirBolsillosSheet', {
                prefill: { from: pocket.id },
              })
            }
          />
        </>
      }
    >
      {detailRows.length > 0 ? (
        <>
          <MovementHeading title="Resumen" />
          {detailRows.map((detail) => (
            <DetailRow key={detail.label} {...detail} />
          ))}
        </>
      ) : null}

      {hasQr ? (
        <View layout={{ marginTop: detailRows.length > 0 ? spacing.lg : 0 }}>
          <PocketQrViewerButton pocket={pocket} />
        </View>
      ) : null}

      {linkedGoals.length > 0 ? (
        <>
          {hasGoalsAbove ? (
            <View
              layout={{ height: 1, marginTop: spacing.lg, marginBottom: spacing.xl }}
              style={{ background: colors.outlineVariant }}
            />
          ) : null}
          <MovementHeading title={linkedGoals.length === 1 ? 'Meta' : 'Metas'} />
          {linkedGoals.map((goal) => (
            <MovementRow
              key={goal.id}
              icon={goal.vehicleRuleId ? 'moto' : 'target'}
              title={goal.title}
              subtitle={
                goal.targetDateISO
                  ? `Objetivo · ${formatSpanishDate(goal.targetDateISO)}`
                  : 'Sin fecha objetivo'
              }
              amount={formatCOP(goal.targetAmount)}
              onPress={() => rootNavigation.navigate('MetaFormSheet', { goalId: goal.id })}
            />
          ))}
        </>
      ) : null}

      {linkedRules.length > 0 ? (
        <>
          {hasRulesAbove ? (
            <View
              layout={{ height: 1, marginTop: spacing.lg, marginBottom: spacing.xl }}
              style={{ background: colors.outlineVariant }}
            />
          ) : null}
          <MovementHeading title="Ingresos y gastos" />
          {linkedRules.slice(0, ruleLimit).map((rule) => (
            <MovementRow
              key={rule.id}
              icon={movementIcon(rule.title, rule.category, rule.kind === 'income' ? 'in' : 'out')}
              title={rule.title}
              subtitle={describeRuleSchedule(rule)}
              amount={formatCOP(rule.kind === 'income' ? rule.amount : -rule.amount, {
                signed: true,
              })}
              onPress={() =>
                navigation.navigate('ReglaDetalle', { ruleId: rule.id, filter: rule.kind })
              }
            />
          ))}
          {linkedRules.length > ruleLimit ? (
            <Button
              variant="ghost"
              title="Ver más ingresos y gastos"
              onPress={() => setRuleLimit((limit) => limit + MAX_PREVIEW_ITEMS)}
            />
          ) : null}
        </>
      ) : null}

      {recentEntries.length > 0 ? (
        <>
          {hasRecentAbove ? (
            <View
              layout={{ height: 1, marginTop: spacing.lg, marginBottom: spacing.xl }}
              style={{ background: colors.outlineVariant }}
            />
          ) : null}
          <MovementHeading title="Movimientos recientes" />
          {recentEntries.slice(0, entryLimit).map((entry) => {
            const delta = entry.pocketDeltas[pocket.id] ?? 0
            return (
              <MovementRow
                key={entry.id}
                icon={movementIcon(entry.title, entry.category, delta >= 0 ? 'in' : 'out')}
                title={entry.title}
                subtitle={formatSpanishDate(entry.effectiveDateISO, 'short')}
                amount={formatCOP(delta, { signed: true })}
                onPress={
                  entry.occurrenceKey
                    ? () =>
                        navigation.navigate('MovimientoDetalle', {
                          occurrenceKey: entry.occurrenceKey!,
                        })
                    : undefined
                }
              />
            )
          })}
          {recentEntries.length > entryLimit ? (
            <Button
              variant="ghost"
              title="Ver movimientos anteriores"
              onPress={() => setEntryLimit((limit) => limit + MAX_PREVIEW_ITEMS)}
            />
          ) : null}
        </>
      ) : null}

      {isEmpty ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Aún no hay movimientos ni pagos asignados a este bolsillo.
        </Text>
      ) : null}
    </MovementPage>
  )
}
