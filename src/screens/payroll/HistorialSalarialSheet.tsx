import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Badge, Button, Card, EmptyStateCard, SheetFormLayout } from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import {
  removeSalaryChange,
  salaryChangeAt,
  upsertSalaryChange,
} from '../../domain/payroll/salaryHistory'
import type { PayrollSalaryChange } from '../../domain/types'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'

export function HistorialSalarialSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'HistorialSalarialSheet'>>()
  const view = usePayrollView()
  const todayISO = useTodayISO()
  const { saveSalaryHistory, syncPayrollSchedule } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()

  const profile = view.profile
  const resolution = view.resolution
  const historyEntries = resolution?.historyEntries ?? []
  const prefillAmount = route.params?.prefillAmount
  const prefillFromISO = route.params?.prefillFromISO

  const defaultsFor = (entries: ReadonlyArray<PayrollSalaryChange>) => {
    if (entries.length > 0) return { amount: 0, fromISO: todayISO }
    return {
      amount: profile?.manualMonthlySalary ?? resolution?.inputAmount ?? view.detectedMonthly ?? 0,
      fromISO: resolution?.startDateISO ?? profile?.employmentStartISO ?? todayISO,
    }
  }

  const initialDefaults = defaultsFor(historyEntries)
  const [editingFromISO, setEditingFromISO] = useState<string | undefined>()
  const [amount, setAmount] = useState(prefillAmount ?? initialDefaults.amount)
  const [fromISO, setFromISO] = useState(prefillFromISO ?? initialDefaults.fromISO)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [error, setError] = useState<string | undefined>()

  const resetToAdd = (entries: ReadonlyArray<PayrollSalaryChange>) => {
    const defaults = defaultsFor(entries)
    setAmount(defaults.amount)
    setFromISO(defaults.fromISO)
    setEditingFromISO(undefined)
    setError(undefined)
    setCalendarOpen(false)
  }

  const startEditing = (entry: PayrollSalaryChange) => {
    setEditingFromISO(entry.effectiveFromISO)
    setAmount(entry.monthlyAmount)
    setFromISO(entry.effectiveFromISO)
    setError(undefined)
    setCalendarOpen(false)
  }

  const save = () => {
    if (!profile) return
    if (amount <= 0) {
      setError('Escribe un salario mayor a $0.')
      return
    }
    const startISO = resolution?.startDateISO ?? profile.employmentStartISO
    if (fromISO < startISO) {
      setError(`La fecha debe ser desde tu ingreso (${formatSpanishDate(startISO, 'medium')}).`)
      return
    }
    let next = upsertSalaryChange(historyEntries, {
      effectiveFromISO: fromISO,
      monthlyAmount: amount,
    })
    if (editingFromISO !== undefined && editingFromISO !== fromISO) {
      next = removeSalaryChange(next, editingFromISO)
    }
    saveSalaryHistory(next)
    syncPayrollSchedule()
    resetToAdd(next)
  }

  const deleteEditing = () => {
    if (editingFromISO === undefined) return
    const next = removeSalaryChange(historyEntries, editingFromISO)
    saveSalaryHistory(next)
    syncPayrollSchedule()
    resetToAdd(next)
  }

  if (!profile) {
    return (
      <SheetFormLayout title="Historial de salario" onClose={() => navigation.goBack()}>
        <EmptyStateCard
          title="Sin salario configurado"
          description="Configura tu salario en prestaciones para registrar su historial."
          primaryAction={{ label: 'Volver', onPress: () => navigation.goBack() }}
        />
      </SheetFormLayout>
    )
  }

  const currentChange = salaryChangeAt(historyEntries, todayISO)
  const entriesDesc = [...historyEntries].sort((a, b) =>
    b.effectiveFromISO.localeCompare(a.effectiveFromISO),
  )
  const isEditing = editingFromISO !== undefined
  const salaryModeLabel = profile.salaryInputMode === 'gross' ? 'bruto' : 'neto'

  const footer = calendarOpen ? (
    <Button
      title="Volver al formulario"
      variant="secondary"
      fullWidth
      onPress={() => setCalendarOpen(false)}
    />
  ) : (
    <Button title="Cerrar" variant="secondary" fullWidth onPress={() => navigation.goBack()} />
  )

  return (
    <SheetFormLayout
      title="Historial de salario"
      onClose={() => navigation.goBack()}
      footer={footer}
    >
      {calendarOpen ? (
        <MovementCalendar
          value={fromISO}
          today={todayISO}
          showQuickDays={false}
          onMonthChange={() => {}}
          onSelect={(value) => {
            setFromISO(value)
            setCalendarOpen(false)
            setError(undefined)
          }}
        />
      ) : (
        <>
          {error ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {error}
            </Text>
          ) : null}

          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              Salarios registrados
            </Text>
            {entriesDesc.length === 0 ? (
              <Text
                color={colors.onSurfaceVariant}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
                fontWeight={typography.bodySm.fontWeight}
              >
                Sin registrar todavía. Agrega tu primer salario con el formulario.
              </Text>
            ) : null}
            {entriesDesc.map((entry, index) => (
              <View key={entry.effectiveFromISO}>
                <View
                  layout={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.md,
                    paddingVertical: spacing.xs,
                  }}
                >
                  <View layout={{ flex: 1, gap: spacing.xxs }}>
                    <Text
                      color={colors.onSurface}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      fontWeight={typography.titleMd.fontWeight}
                      numberOfLines={1}
                    >
                      {`desde ${formatSpanishDate(entry.effectiveFromISO, 'medium')}`}
                    </Text>
                    {entry.effectiveFromISO === currentChange?.effectiveFromISO ? (
                      <Badge label="Vigente" tone="primary" size="sm" />
                    ) : null}
                  </View>
                  <View layout={{ alignItems: 'flex-end', gap: spacing.xxs }}>
                    <Text
                      color={colors.onSurface}
                      font={fonts.tabularBold}
                      fontSize={typography.titleMd.fontSize}
                      lineHeight={typography.titleMd.lineHeight}
                      numberOfLines={1}
                    >
                      {formatCOP(entry.monthlyAmount)}
                    </Text>
                    <Button
                      title="Editar"
                      variant="subtle"
                      size="sm"
                      accessibilityLabel={`Editar salario desde ${formatSpanishDate(entry.effectiveFromISO, 'medium')}`}
                      onPress={() => startEditing(entry)}
                    />
                  </View>
                </View>
                {index < entriesDesc.length - 1 ? (
                  <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
                ) : null}
              </View>
            ))}
          </Card>

          <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              fontWeight={typography.titleMd.fontWeight}
            >
              {isEditing ? 'Editar salario' : 'Agregar salario'}
            </Text>
            <MoneyInput
              label={`Salario mensual ${salaryModeLabel}`}
              value={amount}
              onChangeValue={(value) => {
                setAmount(value)
                setError(undefined)
              }}
              hint="Usa el mismo modo (bruto o neto) en todos los periodos"
            />
            <MovementDateField
              label="Desde"
              value={fromISO}
              actions={[]}
              open={false}
              onToggle={() => {}}
              onCalendar={() => setCalendarOpen(true)}
            />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              Si ya hay un salario desde esa fecha, guardar lo reemplaza
              {isEditing ? ' y borra el que estabas editando' : ''}.
            </Text>
            <Button
              title={isEditing ? 'Guardar cambios' : 'Guardar salario'}
              fullWidth
              onPress={save}
            />
            {isEditing ? (
              <>
                <Button
                  title="Eliminar este salario"
                  variant="destructiveGhost"
                  fullWidth
                  onPress={deleteEditing}
                />
                <Button
                  title="Cancelar edición"
                  variant="subtle"
                  size="sm"
                  layout={{ alignSelf: 'flex-start' }}
                  onPress={() => resetToAdd(historyEntries)}
                />
              </>
            ) : null}
          </Card>
        </>
      )}
    </SheetFormLayout>
  )
}
