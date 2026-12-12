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
  useLedger,
  useTodayISO,
  useVehicleSummary,
} from '../../state/financialSelectors'
import { deletePocketQrFile } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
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

/** Animated monthly-provision count-up on entry (motion recipe 4.11 in spirit). */
function AnimatedMonthlyProvision({ value }: { value: number }) {
  const { colors, fonts, motion, typography } = useTheme()
  const [displayed, setDisplayed] = useState(0)
  const displayedRef = useRef(0)

  useEffect(() => {
    if (!Number.isFinite(value) || value <= 0) {
      displayedRef.current = 0
      setDisplayed(0)
      return
    }
    // Count from the current value: a payment changing the provision while
    // this screen is open tweens from there instead of restarting at $0.
    const from = displayedRef.current
    let frame = 0
    const durationMs = Math.max(1, motion.surfaceEnter * 1000)
    const start = Date.now()
    const step = () => {
      const progress = Math.min(1, (Date.now() - start) / durationMs)
      const eased = 1 - (1 - progress) ** 3
      const next = Math.round(from + (value - from) * eased)
      displayedRef.current = next
      setDisplayed(next)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [motion.surfaceEnter, value])

  return (
    <Text
      color={colors.onSurface}
      font={fonts.tabularBold}
      fontSize={typography.headlineLg.fontSize}
      lineHeight={typography.headlineLg.lineHeight}
      fontWeight={typography.headlineLg.fontWeight}
    >
      {formatCOP(displayed)}
    </Text>
  )
}

export function MiMotoScreen() {
  const planNavigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const summary = useVehicleSummary()
  const ledger = useLedger()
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
    return `Próximos 12 meses en documentos: suman ${formatCOP(total)}${first !== undefined ? `. Próximo: ${first.label}, ${formatSpanishDate(first.dateISO, 'medium')}, ${formatCOP(first.amount)}` : ''}`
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

  const annualTotal = summary.rules
    .filter((rule) => rule.frequency === 'annual')
    .reduce((sum, rule) => sum + rule.amount, 0)
  const goalTargetAmount = annualTotal > 0 ? annualTotal : summary.monthlyProvision * 12

  const yearStripTotal = summary.yearStrip.reduce((sum, month) => sum + month.total, 0)
  const yearStripMax = summary.yearStrip.reduce((max, month) => Math.max(max, month.total), 0)
  const currentMonthISO = todayISO.slice(0, 7)
  const nearestHit = summary.yearStrip
    .flatMap((month) => month.hits)
    .sort((a, b) => (a.dateISO < b.dateISO ? -1 : a.dateISO > b.dateISO ? 1 : 0))[0]

  const kindMax = spendingByKind.reduce((max, row) => Math.max(max, row.net), 0)

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.background }}>
      <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={contentPadding}>
          <EnteringView>
            <Card variant="surface" padding={0} layout={{ gap: 0 }}>
              {photoState.status === 'ready' ? (
                <View
                  layout={{ width: '100%', height: 168, overflow: 'hidden' }}
                  style={{ cornerRadius: radii.lg, maskedCorners: ['topLeft', 'topRight'] }}
                >
                  <Image image={photoState.image} resizeMode="cover" layout={{ flex: 1 }} />
                </View>
              ) : vehicle.photoFileName !== undefined && vehicle.photoFileName !== '' ? (
                // Same-height placeholder while the photo loads (or is missing
                // on this device) so the hero content does not jump.
                <View
                  layout={{
                    width: '100%',
                    height: 168,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  style={{
                    background: colors.surfaceContainerLow,
                    cornerRadius: radii.lg,
                    maskedCorners: ['topLeft', 'topRight'],
                  }}
                >
                  <Icon
                    name="moto"
                    resizeMode="contain"
                    layout={{ width: 44, height: 44 }}
                    style={{ tintColor: colors.onSurfaceVariant }}
                  />
                </View>
              ) : null}
              <View
                layout={{
                  alignItems: 'center',
                  gap: spacing.sm,
                  padding: spacing.lg,
                }}
              >
                {vehicle.photoFileName === undefined || vehicle.photoFileName === '' ? (
                  <View
                    layout={{
                      width: 72,
                      height: 72,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
                  >
                    <Icon
                      name="moto"
                      resizeMode="contain"
                      layout={{ width: 36, height: 36 }}
                      style={{ tintColor: colors.onPrimaryContainer }}
                    />
                  </View>
                ) : null}
                <Text
                  color={colors.onSurface}
                  fontSize={typography.titleLg.fontSize}
                  lineHeight={typography.titleLg.lineHeight}
                  fontWeight={typography.titleLg.fontWeight}
                  textAlign="center"
                  numberOfLines={1}
                >
                  {vehicle.alias}
                </Text>
                {vehicle.plate !== undefined && vehicle.plate !== '' ? (
                  <View
                    layout={{
                      alignSelf: 'center',
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.xs,
                    }}
                    style={{ background: colors.primaryContainer, cornerRadius: radii.full }}
                  >
                    <Text
                      color={colors.onPrimaryContainer}
                      font={fonts.tabularBold}
                      fontSize={typography.monoMd.fontSize}
                      lineHeight={typography.monoMd.lineHeight}
                      fontWeight={typography.monoMd.fontWeight}
                    >
                      {vehicle.plate}
                    </Text>
                  </View>
                ) : null}
                {metaParts.length > 0 ? (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodyMd.fontSize}
                    lineHeight={typography.bodyMd.lineHeight}
                    textAlign="center"
                  >
                    {metaParts.join(' · ')}
                  </Text>
                ) : null}
                {licenseText !== undefined ? (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                    textAlign="center"
                  >
                    {licenseText}
                  </Text>
                ) : null}
                <View layout={{ width: '100%', alignItems: 'flex-end' }}>
                  <Button
                    title="Editar ficha"
                    variant="ghost"
                    size="sm"
                    onPress={() => planNavigation.navigate('MotoFormSheet')}
                  />
                </View>
              </View>
            </Card>
          </EnteringView>

          <EnteringView>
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
                summary.documentDues.map((due) => {
                  const kind = due.expenseKind ?? 'otro'
                  const typeLabel = VEHICLE_EXPENSE_KIND_LABELS[kind]
                  const countdown = humanCountdown(due.daysUntil)
                  return (
                    <View
                      key={due.ruleId}
                      layout={
                        due.overdue ? { gap: spacing.sm, padding: spacing.md } : { gap: spacing.sm }
                      }
                      style={
                        due.overdue
                          ? { background: colors.errorContainer, cornerRadius: radii.lg }
                          : undefined
                      }
                    >
                      <View
                        layout={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: spacing.sm,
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
                            background: due.overdue ? colors.surface : colors.primaryContainer,
                            cornerRadius: radii.full,
                          }}
                        >
                          <Icon
                            name={VEHICLE_KIND_ICONS[kind]}
                            resizeMode="contain"
                            layout={{ width: 20, height: 20 }}
                            style={{
                              tintColor: due.overdue
                                ? colors.onErrorContainer
                                : colors.onPrimaryContainer,
                            }}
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
                            {typeLabel}
                          </Text>
                          {due.title !== typeLabel ? (
                            <Text
                              color={
                                due.overdue ? colors.onErrorContainer : colors.onSurfaceVariant
                              }
                              fontSize={typography.bodySm.fontSize}
                              lineHeight={typography.bodySm.lineHeight}
                              numberOfLines={1}
                            >
                              {due.title}
                            </Text>
                          ) : null}
                          <Text
                            color={due.overdue ? colors.onErrorContainer : colors.onSurfaceVariant}
                            fontSize={typography.bodySm.fontSize}
                            lineHeight={typography.bodySm.lineHeight}
                          >
                            {`${formatSpanishDate(due.dueDateISO, 'medium')} · ${countdown}`}
                          </Text>
                        </View>
                        <Text
                          color={colors.onSurface}
                          font={fonts.tabularBold}
                          fontSize={typography.bodyMd.fontSize}
                          lineHeight={typography.bodyMd.lineHeight}
                          fontWeight={typography.bodyMd.fontWeight}
                        >
                          {formatCOP(due.amount)}
                        </Text>
                      </View>
                      {due.overdue ? <Badge label="Vencido" tone="error" size="sm" /> : null}
                      <View layout={{ alignItems: 'flex-start' }}>
                        <Button
                          title={due.overdue ? 'Marcar como pagado' : 'Ver detalle'}
                          variant={due.overdue ? 'primary' : 'secondary'}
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
                    </View>
                  )
                })
              )}
            </Card>
          </EnteringView>

          <EnteringView>
            <VehicleDocumentsCard vehicle={vehicle} />
          </EnteringView>

          <EnteringView>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelMd.fontSize}
                lineHeight={typography.labelMd.lineHeight}
                fontWeight={typography.labelMd.fontWeight}
              >
                Aparta al mes
              </Text>
              <AnimatedMonthlyProvision value={summary.monthlyProvision} />
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                Tus documentos del año ÷ 12, más tus estimados mensuales.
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
                      const isCurrent = month.monthISO === currentMonthISO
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
                    {nearestHit !== undefined
                      ? `Suman ${formatCOP(yearStripTotal)} en documentos · Próximo: ${nearestHit.label} el ${formatSpanishDate(nearestHit.dateISO, 'short')} · ${formatCOP(nearestHit.amount)}`
                      : `Suman ${formatCOP(yearStripTotal)} en documentos`}
                  </Text>
                </View>
              ) : null}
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
          </EnteringView>

          <EnteringView>
            <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
              <Text
                color={colors.onSurface}
                fontSize={typography.titleLg.fontSize}
                lineHeight={typography.titleLg.lineHeight}
                fontWeight={typography.titleLg.fontWeight}
              >
                Gasto en tu moto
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
