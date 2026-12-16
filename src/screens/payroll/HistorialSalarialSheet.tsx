import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useCallback, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Badge,
  Button,
  Card,
  DangerAction,
  EmptyStateCard,
  FormChapter,
  InlineNotice,
  SheetFormLayout,
} from '../../components/ui'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import {
  removeSalaryChange,
  salaryChangeAt,
  upsertSalaryChange,
} from '../../domain/payroll/salaryHistory'
import type { PayrollSalaryChange } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useTodayISO } from '../../state/financialSelectors'
import { usePayrollView } from '../../state/payrollSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'
import { useSheetBack } from '../useSheetDraft'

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
  const closeCalendar = useCallback(() => setCalendarOpen(false), [])
  const back = calendarOpen ? closeCalendar : undefined
  const close = useSheetBack(navigation, back, back)
  const [error, setError] = useState<{ field: 'amount' | 'date'; message: string }>()
  const [saved, setSaved] = useState(false)

  const resetToAdd = (entries: ReadonlyArray<PayrollSalaryChange>) => {
    const defaults = defaultsFor(entries)
    setAmount(defaults.amount)
    setFromISO(defaults.fromISO)
    setEditingFromISO(undefined)
    setError(undefined)
    setSaved(false)
    setCalendarOpen(false)
  }

  const startEditing = (entry: PayrollSalaryChange) => {
    setEditingFromISO(entry.effectiveFromISO)
    setAmount(entry.monthlyAmount)
    setFromISO(entry.effectiveFromISO)
    setError(undefined)
    setSaved(false)
    setCalendarOpen(false)
  }

  const save = () => {
    if (!profile) return
    if (amount <= 0) {
      setError({ field: 'amount', message: 'Escribe un salario mayor a $0.' })
      return
    }
    const startISO = resolution?.startDateISO ?? profile.employmentStartISO
    if (fromISO < startISO) {
      setError({
        field: 'date',
        message: `La fecha debe ser desde tu ingreso (${formatSpanishDate(startISO, 'medium')}).`,
      })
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
    hapticNotification('success')
    setSaved(true)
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
    <SheetFormLayout title="Historial de salario" onClose={close} footer={footer}>
      {calendarOpen ? (
        <MovementCalendar
          value={fromISO}
          today={todayISO}
          showQuickDays={false}
          onMonthChange={() => {}}
          onSelect={(value) => {
            setFromISO(value)
            setSaved(false)
            setCalendarOpen(false)
            if (error?.field === 'date') setError(undefined)
          }}
        />
      ) : (
        <>
          <FormChapter title="Salarios registrados" />
          <Card variant="surface" padding={spacing.lg} layout={{ gap: spacing.md }}>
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

          <FormChapter title={isEditing ? 'Editar salario' : 'Agregar salario'} />
          <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.md }}>
            <MoneyInput
              label={`Salario mensual ${salaryModeLabel}`}
              value={amount}
              error={error?.field === 'amount' ? error.message : undefined}
              onChangeValue={(value) => {
                setAmount(value)
                setSaved(false)
                if (error?.field === 'amount') setError(undefined)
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
            {error?.field === 'date' ? (
              <Text {...typography.bodySm} color={colors.error}>
                {error.message}
              </Text>
            ) : null}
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
            {saved ? <InlineNotice message="Salario guardado" tone="success" /> : null}
            {isEditing ? (
              <>
                <Button
                  title="Cancelar edición"
                  variant="subtle"
                  size="sm"
                  layout={{ alignSelf: 'flex-start' }}
                  onPress={() => resetToAdd(historyEntries)}
                />
                <DangerAction
                  key={editingFromISO}
                  title="Eliminar este salario"
                  onConfirm={deleteEditing}
                />
              </>
            ) : null}
          </Card>
        </>
      )}
    </SheetFormLayout>
  )
}
