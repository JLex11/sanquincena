import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, Card, EmptyStateCard, SheetFormLayout, TextField } from '../../components/ui'
import { formatCOP } from '../../domain/format'
import { calculateVacations } from '../../domain/payroll/calculate'
import type { RootStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'

function Row({ label, value }: { label: string; value: string }) {
  const { colors, spacing, typography } = useTheme()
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
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {label}
      </Text>
      <Text
        color={colors.onSurface}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  )
}

export function VacacionesSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const view = usePayrollView()
  const { setPayrollVacationTaken } = useFinancialActions()
  const { colors, spacing, typography } = useTheme()
  const calculation = view.calculation
  const [daysText, setDaysText] = useState(() => {
    const year = calculation?.currentYear ?? new Date().getFullYear()
    return String(view.profile?.vacationTakenByYear[String(year)] ?? 0)
  })
  const [saved, setSaved] = useState(false)

  const [missing, setMissing] = useState(false)
  if (!view.isConfigured || !calculation || !view.profile) {
    return (
      <View
        layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: spacing.pageMargin }}
        style={{ background: colors.background }}
      >
        <EmptyStateCard
          title="Sin prestaciones configuradas"
          description="Configura tu salario para calcular las vacaciones causadas."
          primaryAction={{
            label: 'Configurar',
            onPress: () => navigation.navigate('PrestacionesConfigSheet', { firstRun: true }),
          }}
        />
      </View>
    )
  }

  const days = Number(daysText)
  const vacations = calculateVacations({
    monthlySalary: calculation.base.monthlySalary,
    employmentStartISO: view.profile.employmentStartISO,
    asOfISO: calculation.asOfISO,
    year: calculation.currentYear,
    takenDays: days,
    carryoverDays: view.profile.vacationCarryoverDays,
    parametersOverrides: view.profile.parametersOverrides,
  })
  const save = () => {
    if (!daysText) {
      setMissing(true)
      return
    }
    setPayrollVacationTaken(calculation.currentYear, days)
    setSaved(true)
  }

  return (
    <SheetFormLayout
      title="Vacaciones"
      subtitle={`${calculation.currentYear} · ${vacations.balanceDays.toFixed(1)} días disponibles`}
      onClose={() => navigation.goBack()}
      footer={
        <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button
            title="Cerrar"
            variant="ghost"
            layout={{ flex: 1 }}
            onPress={() => navigation.goBack()}
          />
          <Button title="Guardar días" layout={{ flex: 2 }} onPress={save} />
        </View>
      }
    >
      <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.sm }}>
        <Row label="Días del año trabajados" value={`${vacations.daysWorked} de 360`} />
        <Row label="Vacaciones causadas" value={`${vacations.accruedDays.toFixed(1)} días`} />
        <Row label="Días de años anteriores" value={`${vacations.carryoverDays.toFixed(1)} días`} />
        <Row label="Días tomados este año" value={`${vacations.takenDays.toFixed(1)} días`} />
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
        <Row label="Saldo disponible" value={`${vacations.balanceDays.toFixed(1)} días`} />
        <Row label="Valor estimado" value={formatCOP(vacations.amount)} />
      </Card>

      <TextField
        label="Días hábiles tomados este año"
        value={daysText}
        error={missing ? 'Escribe los días tomados o 0 si no has tomado ninguno.' : undefined}
        onBeforeTextChange={(edit) => edit.proposedText.replace(/\D/g, '').slice(0, 4)}
        keyboardType="numeric"
        onChangeText={(value) => {
          setDaysText(value.replace(/[^0-9]/g, ''))
          setSaved(false)
          setMissing(false)
        }}
        placeholder="0"
        hint="Sirve para descontar los días que ya disfrutaste. El saldo de años anteriores se ajusta en la configuración."
      />

      {saved ? (
        <Text
          color={colors.primary}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          ✓ Días actualizados.
        </Text>
      ) : null}

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelSm.fontSize}
        lineHeight={typography.labelSm.lineHeight}
        fontWeight={typography.labelSm.fontWeight}
      >
        Son 15 días hábiles por año, proporcionales al tiempo trabajado. El valor se calcula con el
        salario sin auxilio de transporte ni pagos variables.
      </Text>
    </SheetFormLayout>
  )
}
