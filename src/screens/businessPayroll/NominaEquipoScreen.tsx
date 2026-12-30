import { useNavigation } from 'nitro-ui-navigation'
import { Text, useSafeAreaInsets, View, type ViewRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import {
  AdvancedOptions,
  Button,
  EmptyStateCard,
  FloatingBackButton,
  FloatingHeader,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SettingsRow,
  ToggleSwitch,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface, IconTile } from '../../components/ui/TabSurface'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { formatPaidPaymentReceiptText, listPastPayrollRuns } from '../../domain/businessPayroll/run'
import type { Employee } from '../../domain/businessPayroll/types'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  RootStackParamList,
  StackNavigationProp,
} from '../../navigation/types'
import { useBusinessPayrollSummary } from '../../state/businessPayrollSelectors'
import {
  useFinancialActions,
  useFinancialState,
  useProfileName,
} from '../../state/financialSelectors'
import { copyTextToClipboard } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'

function frequencyLabel(employee: Employee): string {
  switch (employee.payFrequency) {
    case 'weekly':
      return 'Semanal'
    case 'biweekly':
      return 'Cada 14 días'
    case 'semimonthly':
      return 'Quincenal'
    case 'monthly':
      return 'Mensual'
  }
}

function EmployeeRow({ employee, onPress }: { employee: Employee; onPress: () => void }) {
  const { colors, spacing, typography, fonts } = useTheme()
  const subtitle = [
    employee.contractKind === 'labor' ? 'Laboral' : 'Contratista',
    employee.role,
    frequencyLabel(employee),
  ]
    .filter(Boolean)
    .join(' · ')
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress, pressedScale: 0.985 })
  useAccessibility(
    viewRef,
    `${employee.name}. ${subtitle}. ${formatCOP(employee.monthlySalary)} al mes. Editar`,
    'button',
    true,
    false,
    onPress,
  )

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.md,
        minHeight: 68,
      }}
    >
      <IconTile icon="user" />
      <View layout={{ flex: 1, gap: spacing.xxs }}>
        <Text {...typography.titleLg} color={colors.onSurface} numberOfLines={1}>
          {employee.name}
        </Text>
        <Text {...typography.bodySm} color={colors.onSurfaceVariant} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
        <Text {...typography.titleMd} color={colors.onSurface} font={fonts.tabularBold}>
          {formatCOP(employee.monthlySalary)}
        </Text>
        <Text {...typography.labelSm} color={colors.onSurfaceVariant}>
          al mes
        </Text>
      </View>
      <Icon
        name="arrow"
        layout={{ width: 16, height: 16 }}
        style={{ tintColor: colors.onSurfaceVariant }}
      />
    </View>
  )
}

export function NominaEquipoScreen() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'NominaEquipoHome'>>()
  const rootNavigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const state = useFinancialState()
  const businessName = useProfileName()
  const { updateBusinessPayrollSettings, restoreEmployee } = useFinancialActions()
  const { settings, activeCount, currentPeriod, run } = useBusinessPayrollSummary()
  const pastRuns = useMemo(() => listPastPayrollRuns(state), [state])
  const totalPastPayments = useMemo(
    () => pastRuns.reduce((sum, group) => sum + group.payments.length, 0),
    [pastRuns],
  )
  const [historyNotice, setHistoryNotice] = useState<{ message: string; isError?: boolean }>()
  const handleCopyPastReceipt = async (payment: (typeof pastRuns)[number]['payments'][number]) => {
    const text = formatPaidPaymentReceiptText(
      payment.payment,
      payment.employeeName,
      businessName,
      payment.employeeRole,
    )
    const ok = await copyTextToClipboard(text)
    hapticNotification(ok ? 'success' : 'error')
    setHistoryNotice({
      message: ok ? `Colilla de ${payment.employeeName} copiada.` : 'No se pudo copiar la colilla.',
      isError: !ok,
    })
  }
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const split = layout.supportsColumns
  const top = getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact')
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const { colors, spacing, typography, fonts } = useTheme()

  const allEmployees = state.businessPayroll?.employees ?? []
  const activeEmployees = allEmployees.filter((emp) => emp.active)
  const archivedEmployees = allEmployees.filter((emp) => !emp.active)
  const backdropColor = colors.primaryContainer

  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
        split={split}
        top={top}
        bottom={getFloatingBottomContentOffset(insets.bottom, layout.adaptive)}
        onScroll={header.onScroll}
        first={
          <View
            layout={{
              paddingHorizontal: spacing.lg + spacing.xs,
              paddingTop: split ? spacing.lg : top + spacing.sm,
              paddingBottom: spacing.lg + spacing.xs,
              gap: spacing.md,
              alignItems: 'center',
            }}
            style={{ background: backdropColor, ...(split ? { cornerRadius: spacing.lg } : {}) }}
          >
            {activeCount === 0 ? (
              <>
                <Text
                  {...typography.headlineMd}
                  color={colors.onPrimaryContainer}
                  textAlign="center"
                >
                  Aún sin equipo
                </Text>
                <Text {...typography.bodySm} color={colors.onPrimaryContainer} textAlign="center">
                  Agrega empleados o contratistas para proyectar tu nómina.
                </Text>
              </>
            ) : (
              <>
                <Text {...typography.labelMd} color={colors.onPrimaryContainer} textAlign="center">
                  {currentPeriod.label} · {formatSpanishDate(currentPeriod.payDateISO, 'short')}
                </Text>
                <Text
                  {...typography.displayLg}
                  color={colors.onPrimaryContainer}
                  font={fonts.tabularBold}
                >
                  {formatCOP(run.pendingCount === 0 ? run.totalPaidNet : run.totalPendingNet)}
                </Text>
                <Text {...typography.bodySm} color={colors.onPrimaryContainer} textAlign="center">
                  {run.pendingCount === 0
                    ? 'Periodo pagado por completo'
                    : `${run.pendingCount} por pagar · ${run.paidCount} pagados`}
                </Text>
                <Button
                  title={run.pendingCount === 0 ? 'Ver corrida y colillas' : 'Gestionar corrida'}
                  variant={run.pendingCount === 0 ? 'secondary' : 'primary'}
                  fullWidth
                  onPress={() =>
                    rootNavigation.navigate('CorridaNominaSheet', {
                      periodKey: currentPeriod.periodKey,
                    })
                  }
                />
              </>
            )}
          </View>
        }
        second={
          <ConnectedSurface detached={split} backdropColor={backdropColor}>
            <View layout={{ gap: spacing.xl }}>
              {activeEmployees.length > 0 ? (
                <View layout={{ gap: spacing.sm }}>
                  <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text {...typography.headlineMd} color={colors.onSurface} layout={{ flex: 1 }}>
                      {`Equipo (${activeCount})`}
                    </Text>
                    <Button
                      title="Agregar"
                      variant="ghost"
                      size="sm"
                      layout={{ minHeight: 44 }}
                      onPress={() => rootNavigation.navigate('EmpleadoFormSheet', {})}
                    />
                  </View>
                  <View>
                    {activeEmployees.map((employee) => (
                      <EmployeeRow
                        key={employee.id}
                        employee={employee}
                        onPress={() =>
                          rootNavigation.navigate('EmpleadoFormSheet', { employeeId: employee.id })
                        }
                      />
                    ))}
                  </View>
                </View>
              ) : (
                <EmptyStateCard
                  icon={
                    <Icon
                      name="briefcase"
                      layout={{ width: 24, height: 24 }}
                      style={{ tintColor: colors.primary }}
                    />
                  }
                  title="Sin equipo registrado"
                  description="Registra empleados laborales o contratistas para proyectar cada nómina en tu flujo de caja."
                  primaryAction={{
                    label: 'Agregar primera persona',
                    onPress: () => rootNavigation.navigate('EmpleadoFormSheet', {}),
                  }}
                />
              )}

              {activeEmployees.length > 0 ? (
                <>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  <View layout={{ gap: spacing.md }}>
                    <Text {...typography.headlineMd} color={colors.onSurface}>
                      Cargas y reservas del mes
                    </Text>
                    <SettingsRow
                      tonal
                      title="PILA patronal estimada"
                      subtitle={
                        settings.exoneratedHealthParafiscales
                          ? 'Con exoneración de salud y parafiscales'
                          : 'Sin exoneración (incluye salud, SENA e ICBF)'
                      }
                      value={formatCOP(run.totalEmployerPila)}
                      icon="shield"
                    />
                    <SettingsRow
                      tonal
                      isLast
                      title="Provisión prestaciones"
                      subtitle="Prima, cesantías, intereses y vacaciones (informativo)"
                      value={formatCOP(run.totalMonthlyProvisions)}
                      icon="wallet"
                    />
                    <AdvancedOptions
                      title="Configuración de PILA"
                      summary={`${settings.exoneratedHealthParafiscales ? 'Exonerada' : 'Completa'} · ${settings.includePilaInProjection ? 'Incluida en proyección' : 'Solo informativa'}`}
                    >
                      <View layout={{ gap: spacing.xs }}>
                        <ToggleSwitch
                          value={settings.exoneratedHealthParafiscales}
                          onValueChange={(exoneratedHealthParafiscales) =>
                            updateBusinessPayrollSettings({ exoneratedHealthParafiscales })
                          }
                          label="Exoneración de salud y parafiscales"
                          accessibilityLabel="Aplicar exoneración de salud y parafiscales en PILA"
                        />
                        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                          Aplica si eres empresa o tienes 2+ empleados (salarios {'<'} 10 SMMLV,
                          Art. 114-1 E.T.).
                        </Text>
                      </View>
                      <ToggleSwitch
                        value={settings.includePilaInProjection}
                        onValueChange={(includePilaInProjection) =>
                          updateBusinessPayrollSettings({ includePilaInProjection })
                        }
                        label="Incluir PILA en proyección mensual"
                        accessibilityLabel="Incluir PILA estimada en la proyección de caja"
                      />
                    </AdvancedOptions>
                  </View>
                </>
              ) : null}

              {pastRuns.length > 0 ? (
                <>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  <AdvancedOptions
                    title="Historial de pagos"
                    summary={`${pastRuns.length} ${pastRuns.length === 1 ? 'periodo' : 'periodos'} · ${totalPastPayments} ${totalPastPayments === 1 ? 'pago' : 'pagos'}`}
                  >
                    {historyNotice ? (
                      <Text
                        {...typography.bodySm}
                        color={historyNotice.isError ? colors.error : colors.onSurfaceVariant}
                      >
                        {historyNotice.message}
                      </Text>
                    ) : null}
                    {pastRuns.map((group) => (
                      <View key={group.periodKey} layout={{ gap: spacing.xs }}>
                        <View
                          layout={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: spacing.sm,
                          }}
                        >
                          <Text {...typography.titleMd} color={colors.onSurface}>
                            {group.periodLabel}
                          </Text>
                          <Text
                            {...typography.titleMd}
                            color={colors.onSurface}
                            font={fonts.tabularBold}
                          >
                            {formatCOP(group.totalPaidNet)}
                          </Text>
                        </View>
                        {group.payments.map((entry) => (
                          <View
                            key={entry.payment.id}
                            layout={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: spacing.sm,
                              minHeight: 44,
                            }}
                          >
                            <View layout={{ flex: 1, gap: spacing.xxs }}>
                              <Text {...typography.bodyMd} color={colors.onSurface}>
                                {entry.employeeName}
                              </Text>
                              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                                {`${formatSpanishDate(entry.payment.payDateISO, 'short')} · ${formatCOP(entry.payment.netPaid)}`}
                              </Text>
                            </View>
                            <Button
                              title="Colilla"
                              accessibilityLabel={`Copiar colilla histórica de ${entry.employeeName}`}
                              variant="secondary"
                              size="sm"
                              layout={{ minHeight: 44 }}
                              onPress={() => void handleCopyPastReceipt(entry)}
                            />
                          </View>
                        ))}
                      </View>
                    ))}
                  </AdvancedOptions>
                </>
              ) : null}

              {archivedEmployees.length > 0 ? (
                <>
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                  <View layout={{ gap: spacing.xs }}>
                    <Text {...typography.titleMd} color={colors.onSurfaceVariant}>
                      {`Archivados (${archivedEmployees.length})`}
                    </Text>
                    {archivedEmployees.map((emp, index) => (
                      <SettingsRow
                        key={emp.id}
                        tonal
                        title={emp.name}
                        subtitle="Toca para reactivar en tu equipo"
                        icon="user"
                        isLast={index === archivedEmployees.length - 1}
                        onPress={() => restoreEmployee(emp.id)}
                      />
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          </ConnectedSurface>
        }
      />
      <FloatingHeader
        title="Nómina y equipo"
        showSidebarButton={false}
        leftContent={<FloatingBackButton label="Volver" onPress={() => navigation.goBack()} />}
        scroll={header}
        blurSourceRef={contentRef}
      />
    </View>
  )
}
