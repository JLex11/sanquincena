import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, Card, SelectField, SheetFormLayout, ToggleSwitch } from '../../components/ui'
import { AllocationRow, AllocationTotal } from '../../components/ui/AllocationRow'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { getPocket, isOperatingPocket, operatingPocket } from '../../domain/pockets'
import type { FinancialState } from '../../domain/types'
import type { VehicleSavingsItem } from '../../domain/vehicles'
import { hapticNotification } from '../../native/haptics'
import type {
  PlanStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useVehicleSummary,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetDraft } from '../useSheetDraft'
import { VEHICLE_KIND_ICONS } from './motoIcons'
import { SavingsLeadField, validLeadDays } from './SavingsLeadField'
import { vehicleLabels } from './vehicleCopy'

interface SavingsDraft {
  selected: boolean
  leadDays: string
  amount: number
  goalId: string
}

function availableGoals(state: FinancialState) {
  const active = (state.goals ?? []).filter((goal) => goal.status === 'active')
  return active.flatMap((goal) => {
    const pocket = getPocket(state, goal.pocketId)
    if (
      goal.vehicleRuleId ||
      !pocket ||
      pocket.system ||
      pocket.archived ||
      isOperatingPocket(pocket) ||
      active.some((other) => other.id !== goal.id && other.pocketId === pocket.id)
    )
      return []
    return [
      {
        value: goal.id,
        label: goal.title,
        detail: `${pocket.name} · ${formatCOP(pocket.balance)}`,
      },
    ]
  })
}

function Calculation({ item }: { item: VehicleSavingsItem }) {
  const { colors, spacing, typography, fonts } = useTheme()
  return (
    <Card variant="surface" padding={spacing.md} layout={{ gap: spacing.xs }}>
      <Text {...typography.titleMd} color={colors.onSurface}>
        {item.title}
      </Text>
      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
        {`Pago el ${formatSpanishDate(item.dueDateISO)} · Fecha objetivo del ahorro ${formatSpanishDate(item.targetDateISO)}`}
      </Text>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {`Por pagar ${formatCOP(item.amount)} · Ahorrado ${formatCOP(item.saved)}`}
      </Text>
      <Text {...typography.bodyMd} color={colors.onSurface}>
        {`Faltan ${formatCOP(item.remaining)} · ${item.paydaysRemaining} ${item.paydaysRemaining === 1 ? 'cobro' : 'cobros'}`}
      </Text>
      <Text
        {...typography.titleMd}
        font={fonts.tabularBold}
        color={item.immediate > 0 ? colors.error : colors.primary}
      >
        {item.remaining === 0
          ? 'Dinero listo'
          : item.immediate > 0
            ? `Completa hoy ${formatCOP(item.immediate)}`
            : item.nextContribution === 0
              ? 'Aporte de hoy cubierto'
              : `Próximo aporte ${formatCOP(item.nextContribution)}`}
      </Text>
      {!item.goalId ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          Estimación sin meta vinculada.
        </Text>
      ) : null}
    </Card>
  )
}

export function MotoAhorroSheet() {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MotoAhorroSheet'>>()
  const {
    params: { mode, ruleId },
  } = useRoute<ScreenRouteProp<PlanStackParamList, 'MotoAhorroSheet'>>()
  const summary = useVehicleSummary()
  const state = useFinancialState()
  const { configureVehicleGoals, contributeToVehicleGoals } = useFinancialActions()
  const { colors, fonts, spacing, typography } = useTheme()
  const [changes, setChanges] = useState<Record<string, Partial<SavingsDraft>>>({})
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const close = () => navigation.goBack()
  const plan = summary?.savingsPlan
  const source = operatingPocket(state)
  const configure = mode === 'configure'
  const contribute = mode === 'contribute'
  const goals = configure ? availableGoals(state) : []
  const rows = (plan?.items ?? [])
    .filter((item) => {
      if (ruleId && item.ruleId !== ruleId) return false
      if (configure) return !!ruleId || !item.goalId
      if (contribute) return !!item.goalId && item.remaining > 0
      return true
    })
    .map((item) => {
      const rule = summary?.rules.find((rule) => rule.id === item.ruleId)
      const draft: SavingsDraft = {
        selected:
          !contribute ||
          !!ruleId ||
          (plan?.immediate ? item.immediate > 0 : item.nextContribution > 0),
        leadDays: String(rule?.savingsLeadDays ?? 1),
        goalId: item.goalId ?? '',
        amount: item.immediate || item.nextContribution,
        ...changes[item.ruleId],
      }
      return { item, draft }
    })
  const { recovery, clearDraft } = useSheetDraft(
    `vehicle-savings:${summary?.vehicle.id}:${mode}:${ruleId ?? 'all'}`,
    { changes },
    (saved) => {
      setChanges(saved.changes)
      setError('')
    },
  )
  const selected = rows.filter(({ draft }) => draft.selected)
  const total = selected.reduce((sum, { draft }) => sum + draft.amount, 0)
  const editing = configure && !!rows[0]?.item.goalId
  const invalid =
    selected.length === 0 ||
    (configure
      ? selected.some(({ draft }) => !validLeadDays(draft.leadDays))
      : total > source.balance || selected.some(({ draft }) => draft.amount <= 0))
  const change = (id: string, patch: Partial<SavingsDraft>) => {
    setError('')
    setChanges((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }
  const confirm = () => {
    if (!summary || submitting.current || invalid) return
    submitting.current = true
    const result = configure
      ? configureVehicleGoals(
          summary.vehicle.id,
          selected.map(({ item, draft }) => ({
            ruleId: item.ruleId,
            savingsLeadDays: Number(draft.leadDays),
            ...(draft.goalId ? { goalId: draft.goalId } : {}),
          })),
        )
      : contributeToVehicleGoals(
          selected.map(({ draft }) => ({ goalId: draft.goalId, amount: draft.amount })),
        )
    if (!result.ok) {
      submitting.current = false
      setError(result.error ?? 'No se pudo guardar. Revisa los datos.')
      return
    }
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  return (
    <SheetFormLayout
      title={
        editing
          ? 'Anticipación del ahorro'
          : configure
            ? vehicleLabels(summary?.vehicle.kind).goalsTitle
            : contribute
              ? vehicleLabels(summary?.vehicle.kind).contributeTitle
              : 'Cómo calculamos tu aporte'
      }
      subtitle={
        editing
          ? 'Elige cuándo quieres tener el dinero listo.'
          : configure
            ? 'Cada gasto seleccionado tendrá una meta y un bolsillo exclusivo.'
            : contribute
              ? undefined
              : 'Cada gasto tiene su propia fecha objetivo.'
      }
      onClose={close}
      recovery={rows.length > 0 && recovery}
      footer={
        mode === 'calculation' || !rows.length ? (
          <Button title="Cerrar" variant="secondary" onPress={close} />
        ) : (
          <View layout={{ gap: spacing.sm }}>
            {contribute && total > source.balance ? (
              <Text
                {...typography.bodyMd}
                color={colors.error}
              >{`Faltan ${formatCOP(total - source.balance)} en la cuenta. Ajusta los aportes.`}</Text>
            ) : null}
            {error ? (
              <Text color={colors.error} {...typography.bodyMd}>
                {error}
              </Text>
            ) : null}
            <Button
              title={
                configure
                  ? editing
                    ? 'Guardar anticipación'
                    : `Confirmar metas (${selected.length})`
                  : 'Confirmar aportes'
              }
              variant="primary"
              onPress={confirm}
              disabled={invalid}
              leftIcon={
                <Icon
                  name="check"
                  layout={{ width: 20, height: 20 }}
                  style={{ tintColor: colors.onPrimary }}
                />
              }
            />
          </View>
        )
      }
    >
      <View layout={{ gap: spacing.md }}>
        {!rows.length ? (
          <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
            {contribute
              ? 'No hay metas vinculadas pendientes de aporte.'
              : configure
                ? 'No hay gastos pendientes de configurar.'
                : 'No hay pagos programados.'}
          </Text>
        ) : null}
        {mode === 'calculation' && plan ? (
          <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
            <Text
              {...typography.titleMd}
              color={colors.onSurface}
              font={fonts.tabularBold}
            >{`Resto del mes · ${formatCOP(plan.monthRemaining)}`}</Text>
            {plan.immediate > 0 ? (
              <Text
                {...typography.bodyMd}
                color={colors.error}
              >{`Falta hoy ${formatCOP(plan.immediate)}`}</Text>
            ) : null}
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
              {`Próximo cobro${plan.estimated ? ' estimado' : ''} · ${formatSpanishDate(plan.nextPaydayISO)} · ${formatCOP(plan.nextContribution)}`}
            </Text>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Dividimos lo que falta para cada gasto entre los cobros hasta su fecha objetivo.
              Redondeamos al peso superior y descontamos lo que ya aportaste en el cobro de hoy.
            </Text>
          </Card>
        ) : null}
        {contribute && rows.length > 0 ? (
          <>
            <PlanAmount
              label={
                selected.some(({ item }) => item.immediate > 0)
                  ? 'Total para hoy'
                  : plan
                    ? `Total para el ${formatSpanishDate(plan.nextPaydayISO)}`
                    : 'Total a apartar'
              }
              value={formatCOP(total)}
            />
            <PlanLine icon="wallet" title={source.name} value={formatCOP(source.balance)} />
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <Text {...typography.titleLg} color={colors.onSurface}>
              Distribución
            </Text>
            {!ruleId ? (
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Toca el nombre para incluir o quitar un aporte.
              </Text>
            ) : null}
            {plan?.items.some((item) => !item.goalId && item.remaining > 0) ? (
              <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                Solo se incluyen gastos con meta vinculada.
              </Text>
            ) : null}
          </>
        ) : null}
        {rows.map(({ item, draft }) => {
          if (mode === 'calculation') return <Calculation key={item.ruleId} item={item} />
          if (contribute)
            return (
              <AllocationRow
                key={item.ruleId}
                icon={
                  item.expenseKind === 'impuesto'
                    ? 'bank'
                    : VEHICLE_KIND_ICONS[item.expenseKind ?? 'otro']
                }
                label={item.title}
                selected={draft.selected}
                onToggle={
                  ruleId ? undefined : () => change(item.ruleId, { selected: !draft.selected })
                }
                value={draft.amount}
                onChange={(amount) => change(item.ruleId, { amount })}
                error={draft.amount <= 0 ? 'Escribe un monto mayor a cero.' : undefined}
                hint={
                  draft.amount > item.remaining ? 'El excedente quedará en el bolsillo.' : undefined
                }
              />
            )
          const goal = state.goals?.find((goal) => goal.id === draft.goalId)
          const pocket = goal && getPocket(state, goal.pocketId)
          const options = goals.filter(
            (goal) =>
              !selected.some(
                (row) => row.item.ruleId !== item.ruleId && row.draft.goalId === goal.value,
              ),
          )
          return (
            <Card
              key={item.ruleId}
              variant="surface"
              padding={spacing.md}
              layout={{ gap: spacing.sm }}
            >
              {ruleId ? (
                <Text {...typography.titleMd} color={colors.onSurface}>
                  {item.title}
                </Text>
              ) : (
                <ToggleSwitch
                  label={item.title}
                  value={draft.selected}
                  onValueChange={(selected) =>
                    change(item.ruleId, { selected, goalId: configure ? '' : draft.goalId })
                  }
                />
              )}
              <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
                {`${formatSpanishDate(item.dueDateISO)} · ${configure ? 'Por pagar' : 'Faltan'} ${formatCOP(configure ? item.amount : item.remaining)}`}
              </Text>
              {draft.selected && pocket ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {`Bolsillo «${pocket.name}» · ${formatCOP(pocket.balance)}`}
                </Text>
              ) : null}
              {draft.selected && configure ? (
                <View layout={{ gap: spacing.sm }}>
                  {!editing && options.length > 0 ? (
                    <SelectField
                      label="Meta"
                      accessibilityLabel={`Meta para ${item.title}`}
                      options={[{ value: '', label: 'Crear una nueva' }, ...options]}
                      value={draft.goalId}
                      onChange={(goalId) => change(item.ruleId, { goalId })}
                    />
                  ) : null}
                  {draft.goalId && !editing ? (
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      La meta conservará su saldo y se actualizará con el monto y la fecha de este
                      gasto.
                    </Text>
                  ) : null}
                  <SavingsLeadField
                    value={draft.leadDays}
                    dueDate={item.dueDateISO}
                    onChange={(leadDays) => change(item.ruleId, { leadDays })}
                  />
                </View>
              ) : null}
            </Card>
          )
        })}
        {contribute && rows.length > 0 ? (
          <AllocationTotal label="Saldo después" value={source.balance - total} />
        ) : null}
      </View>
    </SheetFormLayout>
  )
}
