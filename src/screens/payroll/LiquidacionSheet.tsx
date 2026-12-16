import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useState } from 'react'
import {
  Button,
  Card,
  EmptyStateCard,
  SheetFormLayout,
  TextField,
  ToggleSwitch,
} from '../../components/ui'
import { useAdaptiveLayout } from '../../components/ui/Adaptive'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { calculateFinalSettlement } from '../../domain/payroll/calculate'
import { buildPayrollInputs } from '../../domain/payroll/resolve'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetBack } from '../useSheetDraft'
import { PayrollColumns } from './PayrollColumns'

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const { adaptive } = useAdaptiveLayout()
  const { colors, fonts, spacing, typography } = useTheme()
  return (
    <View
      layout={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text
        color={strong ? colors.onSurface : colors.onSurfaceVariant}
        fontSize={strong ? typography.titleMd.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleMd.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? typography.titleMd.fontWeight : typography.bodySm.fontWeight}
        numberOfLines={adaptive ? undefined : 1}
        layout={adaptive ? { flexShrink: 1 } : undefined}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        font={strong ? fonts.tabularBold : undefined}
        fontSize={strong ? typography.titleLg.fontSize : typography.bodySm.fontSize}
        lineHeight={strong ? typography.titleLg.lineHeight : typography.bodySm.lineHeight}
        fontWeight={strong ? undefined : typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

export function LiquidacionSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { colors, spacing, typography } = useTheme()
  const [endDateISO, setEndDateISO] = useState(todayISO)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [includePending, setIncludePending] = useState(false)
  const [pendingDays, setPendingDays] = useState(0)
  const [pendingTouched, setPendingTouched] = useState(false)
  const closeCalendar = useCallback(() => setCalendarOpen(false), [])
  const back = calendarOpen ? closeCalendar : undefined
  const close = useSheetBack(navigation, back, back)

  if (!view.isConfigured || !view.profile) {
    return (
      <SheetFormLayout title="Liquidación final" onClose={close}>
        <EmptyStateCard
          title="Sin prestaciones configuradas"
          description="Configura tu salario para estimar una liquidación final."
          primaryAction={{
            label: 'Configurar',
            onPress: () => navigation.navigate('PrestacionesConfigSheet', { firstRun: true }),
          }}
        />
      </SheetFormLayout>
    )
  }

  const { inputs } = buildPayrollInputs({
    profile: view.profile,
    rules: state.rules,
    todayISO,
  })
  const settlement = calculateFinalSettlement({
    ...inputs,
    endDateISO,
    includePendingSalary: includePending,
    pendingSalaryDays: pendingDays,
  })

  return (
    <SheetFormLayout
      wide={!calendarOpen}
      title="Liquidación final"
      subtitle={`Estimación al ${formatSpanishDate(endDateISO, 'medium')}`}
      onClose={close}
      footer={
        <Button
          title={calendarOpen ? 'Volver al cálculo' : 'Cerrar'}
          variant="secondary"
          fullWidth
          onPress={close}
        />
      }
    >
      {calendarOpen ? (
        <MovementCalendar
          value={endDateISO}
          today={todayISO}
          showQuickDays={false}
          onMonthChange={() => {}}
          onSelect={(value) => {
            setEndDateISO(value)
            setCalendarOpen(false)
          }}
        />
      ) : (
        <PayrollColumns
          reverse
          first={
            <>
              <MovementDateField
                label="Fecha de terminación"
                value={endDateISO}
                actions={[]}
                open={false}
                onToggle={() => {}}
                onCalendar={() => setCalendarOpen(true)}
              />

              <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
                <Row label="Prima proporcional" value={formatCOP(settlement.prima.amount)} />
                <Row
                  label="Cesantías proporcionales"
                  value={formatCOP(settlement.cesantias.amount)}
                />
                <Row
                  label="Intereses proporcionales"
                  value={formatCOP(settlement.intereses.amount)}
                />
                <Row label="Vacaciones pendientes" value={formatCOP(settlement.vacations.amount)} />
                {includePending ? (
                  <Row label="Salario pendiente" value={formatCOP(settlement.pendingSalary)} />
                ) : null}
                <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                <Row
                  label={includePending && !pendingDays ? 'Subtotal sin salario' : 'Total estimado'}
                  value={formatCOP(settlement.total)}
                  strong
                />
              </Card>
            </>
          }
          second={
            <>
              <ToggleSwitch
                label="Incluir salario pendiente"
                value={includePending}
                onValueChange={(value) => {
                  setIncludePending(value)
                  setPendingTouched(false)
                }}
              />
              {includePending ? (
                <TextField
                  label="Días de salario pendientes"
                  value={pendingDays === 0 ? '' : String(pendingDays)}
                  placeholder="Ej. 5"
                  error={
                    pendingTouched && pendingDays === 0
                      ? 'Indica cuántos días te deben o desactiva la opción.'
                      : undefined
                  }
                  keyboardType="numeric"
                  onBeforeTextChange={(edit) => edit.proposedText.replace(/[^\d]/g, '').slice(0, 3)}
                  hint={
                    pendingTouched
                      ? 'Se calcula con el salario mensual ÷ 30.'
                      : 'Escribe los días pendientes o desactiva la opción. Se calcula con el salario mensual ÷ 30.'
                  }
                  onChangeText={(value) => {
                    setPendingTouched(true)
                    setPendingDays(Math.max(0, Number.parseInt(value, 10) || 0))
                  }}
                />
              ) : null}

              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                {`Prima del semestre en curso, cesantías e intereses del año y vacaciones. Días: ${settlement.cesantias.daysWorked} del año y ${settlement.prima.daysWorked} del semestre.`}
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
              >
                Si terminas antes del 14 de febrero y aún no te consignaron las cesantías del año
                anterior, agrégalas manualmente. Si ya recibiste la prima de este semestre,
                descuéntala del total.
              </Text>
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.labelSm.fontSize}
                lineHeight={typography.labelSm.lineHeight}
                fontWeight={typography.labelSm.fontWeight}
              >
                Es una estimación. La liquidación oficial puede incluir otros conceptos como
                indemnización, descuentos o salarios pendientes diferentes.
              </Text>
            </>
          }
        />
      )}
    </SheetFormLayout>
  )
}
