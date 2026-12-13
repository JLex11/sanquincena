import { useNavigation } from 'nitro-ui-navigation'
import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import {
  Badge,
  Button,
  Card,
  EmptyStateCard,
  EnteringView,
  FloatingHeader,
  getFloatingHeaderContentOffset,
  SelectField,
  TAB_BAR_HEIGHT,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { addDaysISO, daysBetweenISO, formatCOP, formatSpanishDate } from '../../domain/format'
import { describeRuleSchedule } from '../../domain/frequency'
import type { VehicleExpenseKind } from '../../domain/types'
import { vehicleStoredFileNames } from '../../domain/vehicleDocuments'
import { VEHICLE_CATEGORY, VEHICLE_EXPENSE_KIND_LABELS } from '../../domain/vehiclePresets'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useLedger,
  useTodayISO,
  useVehicleSummary,
} from '../../state/financialSelectors'
import { deletePocketQrFile } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { MotoAmount, MotoSavingsCards } from './MotoSavingsCards'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'
import { VehicleDocumentsCard } from './VehicleDocumentsCard'

const VEHICLE_KIND_ICONS: Record<VehicleExpenseKind, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  impuesto: 'receipt',
  gasolina: 'fuel',
  mantenimiento: 'wrench',
  seguro: 'shield',
  parqueadero: 'receipt',
  otro: 'calendar',
}

/** Visual size of the year-strip bars, derived from the tallest month. */
const YEAR_STRIP_MAX_BAR_HEIGHT = 44
const YEAR_STRIP_MIN_BAR_HEIGHT = 6
/** Fixed width of the spending-by-kind track. */
const KIND_TRACK_WIDTH = 96

function humanCountdown(daysUntil: number): string {
  if (daysUntil === 0) return 'Vence hoy'
  if (daysUntil === 1) return 'Mañana'
  if (daysUntil > 1) return `En ${daysUntil} días`
  if (daysUntil === -1) return 'Venció ayer'
  return `Venció hace ${Math.abs(daysUntil)} días`
}

function formatKm(km: number): string {
  return `${Math.round(km).toLocaleString('es-CO')} km`
}

export function MiMotoScreen() {
  const planNavigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const summary = useVehicleSummary()
  const { paidOccurrenceKeys, paidOccurrenceSnapshots } = useFinancialState()
  const ledger = useLedger()
  const [selectedMonth, setSelectedMonth] = useState<string>()
  const todayISO = useTodayISO()
  const { archiveVehicle } = useFinancialActions()
  const insets = useSafeAreaInsets()
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const [confirmArchive, setConfirmArchive] = useState(false)
  const photoState = useVehiclePhotoImageState(summary?.vehicle.photoFileName)
  const stripRef = useRef<ViewRef | null>(null)
  const stripA11yLabel = ((): string | undefined => {
    if (summary === null) return undefined
    const total = summary.yearStrip.reduce((sum, month) => sum + month.total, 0)
    if (total <= 0) return undefined
    const first = summary.yearStrip
      .flatMap((month) => month.hits)
      .sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))[0]
    return `Próximos 12 meses de pagos. Suman ${formatCOP(total)}${first !== undefined ? `. Próximo pago de ${first.label} el ${formatSpanishDate(first.dateISO, 'medium')} por ${formatCOP(first.amount)}` : ''}`
  })()
  useAccessibility(stripRef, stripA11yLabel, 'text', true, false, () => {})

  useEffect(() => {
    if (!confirmArchive) return
    const timer = setTimeout(() => setConfirmArchive(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmArchive])

  const contentPadding = {
    paddingHorizontal: spacing.pageMargin,
    paddingTop: getFloatingHeaderContentOffset(insets.top),
    paddingBottom: spacing.xl,
    gap: spacing.lg,
  } as const

  const spendingByKind = useMemo(() => {
    if (summary === null) return []
    const fromISO = addDaysISO(todayISO, -365)
    const totals = new Map<string, { label: string; net: number }>()
    for (const entry of ledger) {
      if (entry.vehicleId !== summary.vehicle.id) continue
      if (entry.effectiveDateISO < fromISO || entry.effectiveDateISO > todayISO) continue
      if (entry.amount === 0) continue
      const label =
        entry.vehicleExpenseKind !== undefined
          ? VEHICLE_EXPENSE_KIND_LABELS[entry.vehicleExpenseKind]
          : entry.category !== '' && entry.category !== VEHICLE_CATEGORY
            ? entry.category
            : VEHICLE_CATEGORY
      const current = totals.get(label)
      if (current !== undefined) current.net -= entry.amount
      else totals.set(label, { label, net: -entry.amount })
    }
    return [...totals.values()].filter((row) => row.net > 0).sort((a, b) => b.net - a.net)
  }, [ledger, summary, todayISO])

  if (summary === null) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <ScrollViewContent layout={contentPadding}>
            <EmptyStateCard
              title="Registra tu moto"
              description="Registra tu moto y lleva en un solo lugar el SOAT, la revisión técnico-mecánica, el impuesto vehicular y la gasolina."
              icon={
                <Icon
                  name="moto"
                  resizeMode="contain"
                  layout={{ width: 24, height: 24 }}
                  style={{ tintColor: colors.onPrimaryContainer }}
                />
              }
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
  const metaParts: string[] = [
    ...(vehicle.brand !== undefined && vehicle.brand.trim() !== '' ? [vehicle.brand] : []),
    ...(vehicle.model !== undefined && vehicle.model.trim() !== '' ? [vehicle.model] : []),
    ...(vehicle.year !== undefined ? [vehicle.year.toString()] : []),
    ...(vehicle.engineCc !== undefined ? [`${vehicle.engineCc} cc`] : []),
    ...(vehicle.color !== undefined && vehicle.color.trim() !== '' ? [vehicle.color] : []),
    ...(vehicle.currentKm !== undefined ? [formatKm(vehicle.currentKm)] : []),
  ]
  const licenseText =
    vehicle.licenseExpiryISO !== undefined
      ? `${formatSpanishDate(vehicle.licenseExpiryISO, 'medium')} · ${humanCountdown(daysBetweenISO(todayISO, vehicle.licenseExpiryISO))}`
      : undefined

  const { savingsPlan: plan } = summary
  const yearStripTotal = summary.yearStrip.reduce((sum, month) => sum + month.total, 0)
  const yearStripMax = summary.yearStrip.reduce((max, month) => Math.max(max, month.total), 0)
  const selected =
    summary.yearStrip.find((month) => month.monthISO === selectedMonth) ??
    summary.yearStrip.find((month) => month.total > 0)
  const paidMaintenance = summary.rules.filter(
    (rule) =>
      rule.vehicleExpenseKind === 'mantenimiento' &&
      rule.frequency === 'once' &&
      paidOccurrenceKeys[`${rule.id}:${rule.startDateISO}`] === true,
  )

  const kindMax = spendingByKind.reduce((max, row) => Math.max(max, row.net), 0)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={contentPadding}>
          <EnteringView>
            <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.xs }}>
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View
                  layout={{
                    width: 64,
                    height: 64,
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  style={{ background: colors.primaryContainer, cornerRadius: radii.lg }}
                >
                  {photoState.status === 'ready' ? (
                    <Image
                      image={photoState.image}
                      resizeMode="cover"
                      layout={{ width: '100%', height: '100%' }}
                    />
                  ) : (
                    <Icon
                      name="moto"
                      resizeMode="contain"
                      layout={{ width: 32, height: 32 }}
                      style={{ tintColor: colors.onPrimaryContainer }}
                    />
                  )}
                </View>
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text color={colors.onSurface} {...typography.titleLg}>
                    {vehicle.alias}
                  </Text>
                  {metaParts.length > 0 ? (
                    <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                      {metaParts.join(' · ')}
                    </Text>
                  ) : null}
                </View>
              </View>
              {licenseText !== undefined ? (
                <Text
                  color={colors.onSurfaceVariant}
                  {...typography.bodySm}
                >{`Licencia · ${licenseText}`}</Text>
              ) : null}
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                {vehicle.plate ? (
                  <Badge
                    label={vehicle.plate}
                    tabular
                    tone="primary"
                    layout={{ alignSelf: 'center' }}
                  />
                ) : (
                  <View />
                )}
                <Button
                  title="Editar ficha"
                  variant="ghost"
                  size="sm"
                  onPress={() => planNavigation.navigate('MotoFormSheet')}
                />
              </View>
            </Card>
          </EnteringView>

          <MotoSavingsCards plan={plan} />
          {paidMaintenance.length > 0 ? (
            <Card layout={{ gap: spacing.md }}>
              <Text color={colors.onSurface} {...typography.titleLg}>
                Mantenimientos pagados
              </Text>
              {paidMaintenance.map((rule) => (
                <View key={rule.id} layout={{ gap: spacing.xs }}>
                  <MotoAmount
                    label={rule.title}
                    amount={Math.abs(
                      paidOccurrenceSnapshots?.[`${rule.id}:${rule.startDateISO}`]?.amount ??
                        rule.amount,
                    )}
                  />
                  <Button
                    title="Programar el siguiente"
                    accessibilityLabel={`Programar el siguiente mantenimiento de ${rule.title}`}
                    variant="secondary"
                    onPress={() =>
                      planNavigation.navigate('MotoGastoSheet', {
                        presetId: 'mantenimiento',
                        scheduled: true,
                        title: rule.title,
                        amount: rule.amount,
                        ...(rule.savingsLeadDays !== undefined
                          ? { savingsLeadDays: rule.savingsLeadDays }
                          : {}),
                      })
                    }
                  />
                </View>
              ))}
            </Card>
          ) : null}

          <EnteringView>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text {...typography.titleLg} color={colors.onSurface}>
                Próximos pagos
              </Text>
              {yearStripTotal > 0 ? (
                <View layout={{ gap: spacing.sm }}>
                  <View
                    ref={stripRef}
                    layout={{
                      flexDirection: 'row',
                      alignItems: 'flex-end',
                      gap: spacing.xxs,
                    }}
                  >
                    {summary.yearStrip.map((month) => {
                      const isCurrent = month.monthISO === selected?.monthISO
                      const barHeight =
                        month.total > 0 && yearStripMax > 0
                          ? Math.max(
                              YEAR_STRIP_MIN_BAR_HEIGHT,
                              Math.round((month.total / yearStripMax) * YEAR_STRIP_MAX_BAR_HEIGHT),
                            )
                          : 2
                      return (
                        <View
                          key={month.monthISO}
                          layout={{ flex: 1, alignItems: 'center', gap: spacing.xs }}
                        >
                          <View
                            layout={{
                              width: '100%',
                              height: YEAR_STRIP_MAX_BAR_HEIGHT,
                              justifyContent: 'flex-end',
                            }}
                          >
                            <View
                              layout={{ width: '100%', height: barHeight }}
                              style={{
                                background:
                                  month.total > 0 ? colors.primary : colors.surfaceContainerHigh,
                                cornerRadius: radii.sm,
                                ...(month.total > 0 && !isCurrent ? { opacity: 0.45 } : {}),
                              }}
                            />
                          </View>
                          <Text
                            color={isCurrent ? colors.onSurface : colors.onSurfaceVariant}
                            fontSize={typography.labelSm.fontSize}
                            lineHeight={typography.labelSm.lineHeight}
                            fontWeight={isCurrent ? 'semibold' : typography.labelSm.fontWeight}
                          >
                            {month.label}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    {`${formatCOP(yearStripTotal)} en los próximos 12 meses`}
                  </Text>
                  {selected ? (
                    <>
                      <SelectField
                        label="Consultar mes"
                        options={summary.yearStrip.map((month) => ({
                          label: formatSpanishDate(`${month.monthISO}-01`, 'monthYear'),
                          value: month.monthISO,
                          detail: formatCOP(month.total),
                        }))}
                        value={selected.monthISO}
                        onChange={setSelectedMonth}
                      />
                      {selected.hits.length === 0 ? (
                        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                          Sin pagos este mes.
                        </Text>
                      ) : null}
                      {selected.hits.map((hit) => {
                        const due = plan.items.find(
                          (item) =>
                            item.ruleId === hit.ruleId &&
                            item.occurrenceDateISO === hit.occurrenceDateISO,
                        )
                        return (
                          <View
                            key={`${hit.ruleId}:${hit.occurrenceDateISO}`}
                            layout={{ gap: spacing.xxs }}
                          >
                            <MotoAmount
                              label={`${formatSpanishDate(hit.dateISO, 'short')} · ${due?.title ?? hit.label}`}
                              amount={hit.amount}
                            />
                            <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                              {due === undefined
                                ? 'Ahorro disponible al cerrar el vencimiento anterior'
                                : due.remaining === 0
                                  ? 'Dinero listo'
                                  : due.goalId
                                    ? `Reservado · ${formatCOP(due.saved)}`
                                    : 'Sin meta de ahorro'}
                            </Text>
                          </View>
                        )
                      })}
                    </>
                  ) : null}
                </View>
              ) : (
                <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                  Sin pagos programados en los próximos 12 meses.
                </Text>
              )}
            </Card>
          </EnteringView>
          <EnteringView>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text color={colors.onSurface} {...typography.titleLg}>
                Presupuesto mensual
              </Text>
              {plan.budgetItems.map((item) => (
                <MotoAmount key={item.ruleId} label={item.title} amount={item.amount} />
              ))}
              {plan.budgetItems.length === 0 ? (
                <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                  Puedes añadir estimados de gasolina, parqueadero o mantenimiento.
                </Text>
              ) : (
                <MotoAmount label="Total habitual" amount={plan.monthlyBudget} strong />
              )}
              <Card variant="low" padding={spacing.md} layout={{ gap: spacing.xs }}>
                <MotoAmount
                  label="Costo mensual promedio estimado"
                  amount={summary.monthlyProvision}
                  strong
                />
                <Text color={colors.onSurfaceVariant} {...typography.bodySm}>
                  Incluye los gastos habituales y los pagos recurrentes repartidos por mes. Los
                  pagos únicos se muestran aparte.
                </Text>
              </Card>
            </Card>
          </EnteringView>

          <EnteringView>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
              >
                Gasto real
              </Text>
              {summary.spentLast12Months === 0 ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodyMd.fontSize}
                  lineHeight={typography.bodyMd.lineHeight}
                >
                  Cuando pagues gastos de tu moto, aparecerán aquí por mes.
                </Text>
              ) : (
                <>
                  <View
                    layout={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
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
                      font={fonts.tabularBold}
                      fontSize={typography.bodyMd.fontSize}
                      lineHeight={typography.bodyMd.lineHeight}
                      fontWeight={typography.bodyMd.fontWeight}
                    >
                      {formatCOP(summary.spentThisMonth)}
                    </Text>
                  </View>
                  <View
                    layout={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      gap: spacing.sm,
                    }}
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
                      font={fonts.tabularBold}
                      fontSize={typography.bodyMd.fontSize}
                      lineHeight={typography.bodyMd.lineHeight}
                      fontWeight={typography.bodyMd.fontWeight}
                    >
                      {formatCOP(summary.spentLast12Months)}
                    </Text>
                  </View>
                  {spendingByKind.map((row) => (
                    <View
                      key={row.label}
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing.sm,
                      }}
                    >
                      <Text
                        color={colors.onSurfaceVariant}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        numberOfLines={1}
                        layout={{ flex: 1 }}
                      >
                        {row.label}
                      </Text>
                      <View
                        layout={{
                          width: KIND_TRACK_WIDTH,
                          height: spacing.sm,
                          overflow: 'hidden',
                        }}
                        style={{
                          background: colors.surfaceContainer,
                          cornerRadius: radii.full,
                        }}
                      >
                        <View
                          layout={{
                            height: spacing.sm,
                            width:
                              kindMax > 0
                                ? Math.max(2, Math.round((row.net / kindMax) * KIND_TRACK_WIDTH))
                                : 0,
                          }}
                          style={{ background: colors.primary, cornerRadius: radii.full }}
                        />
                      </View>
                      <Text
                        color={colors.onSurface}
                        font={fonts.tabularBold}
                        fontSize={typography.bodySm.fontSize}
                        lineHeight={typography.bodySm.lineHeight}
                        fontWeight={typography.bodySm.fontWeight}
                      >
                        {formatCOP(row.net)}
                      </Text>
                    </View>
                  ))}
                </>
              )}
            </Card>
          </EnteringView>

          <EnteringView>
            <VehicleDocumentsCard vehicle={vehicle} />
          </EnteringView>

          <EnteringView>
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
                    padding={spacing.md}
                    accessibilityLabel={`${rule.title}. ${describeRuleSchedule(rule)}. ${formatCOP(rule.amount)}`}
                    onPress={() =>
                      rootNavigation.navigate('MovimientoFormSheet', { ruleId: rule.id })
                    }
                  >
                    <View
                      layout={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing.md,
                      }}
                    >
                      <View
                        layout={{
                          width: 40,
                          height: 40,
                          flexShrink: 0,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        style={{
                          background: colors.primaryContainer,
                          cornerRadius: radii.full,
                        }}
                      >
                        <Icon
                          name={VEHICLE_KIND_ICONS[rule.vehicleExpenseKind ?? 'otro']}
                          resizeMode="contain"
                          layout={{ width: 20, height: 20 }}
                          style={{ tintColor: colors.onPrimaryContainer }}
                        />
                      </View>
                      <View layout={{ flex: 1, gap: spacing.xxs }}>
                        <Text
                          color={colors.onSurface}
                          fontSize={typography.titleMd.fontSize}
                          lineHeight={typography.titleMd.lineHeight}
                          fontWeight={typography.titleMd.fontWeight}
                          numberOfLines={1}
                        >
                          {rule.title}
                        </Text>
                        <Text
                          color={colors.onSurfaceVariant}
                          fontSize={typography.bodySm.fontSize}
                          lineHeight={typography.bodySm.lineHeight}
                          numberOfLines={1}
                        >
                          {describeRuleSchedule(rule)}
                        </Text>
                      </View>
                      <Text
                        color={colors.onSurface}
                        font={fonts.tabularBold}
                        fontSize={typography.titleMd.fontSize}
                        lineHeight={typography.titleMd.lineHeight}
                        fontWeight={typography.titleMd.fontWeight}
                      >
                        {formatCOP(rule.amount)}
                      </Text>
                    </View>
                  </Card>
                ))
              )}
            </View>
          </EnteringView>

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
                hapticNotification('warning')
                setConfirmArchive(true)
                return
              }
              hapticNotification('success')
              archiveVehicle(vehicle.id)
              for (const fileName of vehicleStoredFileNames(vehicle)) {
                void deletePocketQrFile(fileName)
              }
              setConfirmArchive(false)
            }}
          />
        </ScrollViewContent>
      </ScrollView>
      <View
        layout={{
          paddingHorizontal: spacing.pageMargin,
          paddingTop: spacing.md,
          // The tab bar overlays this stack screen, so lift the pinned CTA
          // above it (same inset arithmetic as getFloatingBottomContentOffset).
          paddingBottom: insets.bottom + TAB_BAR_HEIGHT + spacing.sm,
        }}
        style={{ background: colors.background }}
      >
        <Button
          title="Añadir gasto de la moto"
          variant="primary"
          layout={{ width: '100%' }}
          onPress={() => planNavigation.navigate('MotoGastoSheet', {})}
        />
      </View>
      <FloatingHeader title="Mi moto" />
    </View>
  )
}
