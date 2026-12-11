import { useNavigation } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
} from '../../components/ui'
import { daysBetweenISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import { VEHICLE_EXPENSE_KIND_LABELS } from '../../domain/vehiclePresets'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useTodayISO, useVehicleSummary } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'

export function MiMotoScreen() {
  const planNavigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const summary = useVehicleSummary()
  const todayISO = useTodayISO()
  const { archiveVehicle } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const { colors, spacing, typography } = useTheme()
  const [confirmArchive, setConfirmArchive] = useState(false)

  useEffect(() => {
    if (!confirmArchive) return
    const timer = setTimeout(() => setConfirmArchive(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmArchive])

  const contentPadding = {
    paddingHorizontal: spacing.pageMargin,
    paddingTop: getFloatingHeaderContentOffset(insets.top),
    paddingBottom: getFloatingBottomContentOffset(insets.bottom),
    gap: spacing.lg,
  } as const

  if (summary === null) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <ScrollViewContent layout={contentPadding}>
            <EmptyStateCard
              title="Registra tu moto"
              description="Registra tu moto y lleva en un solo lugar el SOAT, la revisión técnico-mecánica, el impuesto vehicular y la gasolina."
              primaryAction={{
                label: 'Registrar mi moto',
                onPress: () => planNavigation.navigate('MotoFormSheet'),
              }}
            />
          </ScrollViewContent>
        </ScrollView>
        <FloatingHeader title="Mi moto" />
      </View>
    )
  }

  const { vehicle } = summary
  const brandModelYear = [vehicle.brand, vehicle.model, vehicle.year?.toString()]
    .filter((value): value is string => value !== undefined && value.trim() !== '')
    .join(' · ')
  const licenseDays =
    vehicle.licenseExpiryISO !== undefined
      ? daysBetweenISO(todayISO, vehicle.licenseExpiryISO)
      : undefined
  const licenseSuffix =
    licenseDays === undefined
      ? ''
      : licenseDays > 1
        ? ` · vence en ${licenseDays} días`
        : licenseDays === 1
          ? ' · vence mañana'
          : licenseDays === 0
            ? ' · vence hoy'
            : licenseDays === -1
              ? ' · venció ayer'
              : ` · venció hace ${Math.abs(licenseDays)} días`
  const licenseText =
    vehicle.licenseExpiryISO !== undefined
      ? formatSpanishDate(vehicle.licenseExpiryISO, 'medium') + licenseSuffix
      : undefined

  const annualTotal = summary.rules
    .filter((rule) => rule.frequency === 'annual')
    .reduce((sum, rule) => sum + rule.amount, 0)
  const goalTargetAmount = annualTotal > 0 ? annualTotal : summary.monthlyProvision * 12

  const fichaRows: ReadonlyArray<{ label: string; value: string }> = [
    ...(brandModelYear !== '' ? [{ label: 'Marca / modelo / año', value: brandModelYear }] : []),
    ...(vehicle.plate !== undefined ? [{ label: 'Placa', value: vehicle.plate }] : []),
    ...(vehicle.engineCc !== undefined
      ? [{ label: 'Cilindraje', value: `${vehicle.engineCc} cc` }]
      : []),
    ...(vehicle.color !== undefined ? [{ label: 'Color', value: vehicle.color }] : []),
    ...(licenseText !== undefined ? [{ label: 'Licencia', value: licenseText }] : []),
  ]

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={contentPadding}>
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
              numberOfLines={1}
            >
              {vehicle.alias}
            </Text>
            {fichaRows.map((row) => (
              <View
                key={row.label}
                layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}
              >
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                  fontWeight={typography.labelMd.fontWeight}
                >
                  {row.label}
                </Text>
                <Text
                  color={colors.onSurface}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                  textAlign="end"
                  layout={{ flex: 1 }}
                >
                  {row.value}
                </Text>
              </View>
            ))}
            <Button
              title="Editar ficha"
              variant="secondary"
              onPress={() => planNavigation.navigate('MotoFormSheet')}
            />
          </Card>

          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Vencimientos
            </Text>
            {summary.documentDues.length === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Todavía no tienes vencimientos registrados. Agrega tu SOAT, revisión
                técnico-mecánica o impuesto vehicular desde «Añadir gasto de la moto».
              </Text>
            ) : (
              summary.documentDues.map((due, index) => (
                <View key={due.ruleId} layout={{ gap: spacing.xs }}>
                  {index > 0 ? (
                    <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  ) : null}
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      color={colors.onSurfaceVariant}
                      fontSize={typography.labelMd.fontSize}
                      lineHeight={typography.labelMd.lineHeight}
                      fontWeight={typography.labelMd.fontWeight}
                      numberOfLines={1}
                      layout={{ flex: 1 }}
                    >
                      {due.expenseKind !== undefined
                        ? VEHICLE_EXPENSE_KIND_LABELS[due.expenseKind]
                        : 'Documento'}
                    </Text>
                    <Badge
                      label={
                        due.overdue
                          ? 'Vencido'
                          : due.daysUntil === 0
                            ? 'Vence hoy'
                            : due.daysUntil === 1
                              ? 'Mañana'
                              : `${due.daysUntil} días`
                      }
                      tone={due.overdue ? 'error' : due.daysUntil <= 30 ? 'warning' : 'neutral'}
                      size="sm"
                    />
                  </View>
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.bodyMd.fontSize}
                      lineHeight={typography.bodyMd.lineHeight}
                      numberOfLines={1}
                      layout={{ flex: 1 }}
                    >
                      {due.title}
                    </Text>
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.bodyMd.fontSize}
                      lineHeight={typography.bodyMd.lineHeight}
                      fontWeight={typography.bodyMd.fontWeight}
                    >
                      {formatCOP(due.amount)}
                    </Text>
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {formatSpanishDate(due.dueDateISO, 'medium')}
                  </Text>
                  <Button
                    title={due.overdue ? 'Marcar como pagado' : 'Ver detalle'}
                    variant="secondary"
                    size="sm"
                    onPress={() =>
                      due.overdue
                        ? rootNavigation.navigate('MarcarPagoSheet', {
                            occurrenceKey: `${due.ruleId}:${due.occurrenceDateISO}`,
                            fallbackTitle: due.title,
                            fallbackAmount: due.amount,
                            fallbackDateISO: due.occurrenceDateISO,
                          })
                        : planNavigation.navigate('MovimientoDetalle', {
                            occurrenceKey: `${due.ruleId}:${due.occurrenceDateISO}`,
                          })
                    }
                  />
                </View>
              ))
            )}
          </Card>

          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              Aparta al mes
            </Text>
            <Text
              color={colors.onSurface}
              fontSize={typography.headlineLg.fontSize}
              lineHeight={typography.headlineLg.lineHeight}
              fontWeight={typography.headlineLg.fontWeight}
            >
              {formatCOP(summary.monthlyProvision)}
            </Text>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              Tus pagos anuales divididos entre 12, más tus estimados mensuales de la moto.
            </Text>
            {summary.monthlyProvision > 0 ? (
              <Button
                title="Crear meta de ahorro"
                variant="primary"
                onPress={() =>
                  rootNavigation.navigate('MetaFormSheet', {
                    prefill: { title: 'Moto: documentos', targetAmount: goalTargetAmount },
                  })
                }
              />
            ) : null}
          </Card>

          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Gasto en tu moto
            </Text>
            <View
              layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Este mes
              </Text>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {formatCOP(summary.spentThisMonth)}
              </Text>
            </View>
            <View
              layout={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}
            >
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Últimos 12 meses
              </Text>
              <Text
                color={colors.onSurface}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
                fontWeight={typography.bodyMd.fontWeight}
              >
                {formatCOP(summary.spentLast12Months)}
              </Text>
            </View>
          </Card>

          <View layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleLg.fontSize}
              lineHeight={typography.titleLg.lineHeight}
              fontWeight={typography.titleLg.fontWeight}
            >
              Gastos de tu moto
            </Text>
            {summary.rules.length === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodyMd.fontSize}
                lineHeight={typography.bodyMd.lineHeight}
              >
                Todavía no tienes gastos de la moto. Añade gasolina, mantenimiento o uno de tus
                documentos para ver aquí su detalle.
              </Text>
            ) : (
              summary.rules.map((rule) => (
                <Card
                  key={rule.id}
                  variant="surface"
                  padding={spacing.lg}
                  layout={{ gap: spacing.xs }}
                  accessibilityLabel={`${rule.title}. ${describeRuleSchedule(rule)}. ${formatCOP(rule.amount)}`}
                  onPress={() =>
                    rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id })
                  }
                >
                  <View
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
                  >
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                      layout={{ flex: 1 }}
                    >
                      {rule.title}
                    </Text>
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                    >
                      {formatCOP(rule.amount)}
                    </Text>
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {describeRuleSchedule(rule)}
                  </Text>
                  {rule.vehicleExpenseKind !== undefined ? (
                    <Badge
                      label={VEHICLE_EXPENSE_KIND_LABELS[rule.vehicleExpenseKind]}
                      tone="neutral"
                      size="sm"
                    />
                  ) : null}
                </Card>
              ))
            )}
          </View>

          <Button
            title="Añadir gasto de la moto"
            variant="primary"
            onPress={() => planNavigation.navigate('MotoGastoSheet', {})}
          />
          {confirmArchive ? (
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
            >
              Se archivará la ficha y se pausarán sus gastos futuros. El historial de pagos se
              conserva.
            </Text>
          ) : null}
          <Button
            title={confirmArchive ? 'Toca otra vez para archivar' : 'Archivar moto'}
            variant="destructiveGhost"
            onPress={() => {
              if (!confirmArchive) {
                setConfirmArchive(true)
                return
              }
              hapticNotification('warning')
              archiveVehicle(vehicle.id)
              setConfirmArchive(false)
            }}
          />
        </ScrollViewContent>
      </ScrollView>
      <FloatingHeader title="Mi moto" />
    </View>
  )
}
