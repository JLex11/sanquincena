import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  DangerAction,
  EnteringView,
  InlineNotice,
  isValidISODateInput,
  ProgressBar,
  SheetBackButton,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import { formatCOP } from '../../domain/format'
import { goalFunding } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import { markExplicitSubPageNavigation } from '../../navigation/tabReset'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import {
  useFinancialActions,
  useFinancialState,
  useGoalProgress,
  usePayCycle,
  useTodayISO,
} from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'

import { useSheetBack, useSheetDraft } from '../useSheetDraft'

const DEEP_LINK_DELAY_MS = 180

interface GoalErrors {
  title?: string
  amount?: string
  date?: string
}

export function MetaFormSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'MetaFormSheet'>>()
  const route = useRoute<ScreenRouteProp<RootStackParamList, 'MetaFormSheet'>>()
  const { createGoal, updateGoal, archiveGoal, contributeToGoal } = useFinancialActions()
  const todayISO = useTodayISO()
  const state = useFinancialState()
  const goals = useGoalProgress()
  const { colors, spacing, typography } = useTheme()
  const goalId = route.params?.goalId
  const contributionOnly = !!goalId && route.params?.contribution !== undefined
  const existing = goalId !== undefined ? goals.find((item) => item.goal.id === goalId) : undefined
  const prefill = existing?.goal.vehicleRuleId ? undefined : route.params?.prefill

  const [title, setTitle] = useState(prefill?.title ?? existing?.goal.title ?? '')
  const [targetAmount, setTargetAmount] = useState(
    prefill?.targetAmount ?? existing?.goal.targetAmount ?? 0,
  )
  const [targetDate, setTargetDate] = useState(
    prefill?.targetDateISO ?? existing?.goal.targetDateISO ?? '',
  )
  const [contribution, setContribution] = useState(() =>
    existing ? (route.params?.contribution ?? 0) : 0,
  )
  const [errors, setErrors] = useState<GoalErrors>({})
  const [contributionError, setContributionError] = useState<string>()
  const [lastContribution, setLastContribution] = useState(0)
  const titleRef = useRef<TextInputRef>(null)
  const targetRef = useRef<MoneyInputHandle>(null)
  const contributionRef = useRef<MoneyInputHandle>(null)
  const [context, setContext] = useState<'form' | 'calendar'>('form')
  const [dateActionsOpen, setDateActionsOpen] = useState(false)
  const [, setCalendarRevision] = useState(0)

  const returnToForm = useCallback(() => setContext('form'), [])
  const calendarBack = context === 'calendar' ? returnToForm : undefined
  const close = useSheetBack(navigation, calendarBack, calendarBack)
  const { recovery, clearDraft } = useSheetDraft(
    contributionOnly
      ? `goal-contribution:${goalId}`
      : `goal:${goalId ?? 'new'}:${JSON.stringify(prefill)}`,
    { title, targetAmount, targetDate, contribution },
    (saved) => {
      setTitle(saved.title)
      setTargetAmount(saved.targetAmount)
      setTargetDate(saved.targetDate)
      setContribution(saved.contribution)
      setErrors({})
      setContributionError(undefined)
    },
  )

  const submittingRef = useRef(false)
  const contributingRef = useRef(false)
  const handleSave = () => {
    if (submittingRef.current) return
    if (goalId && !existing) {
      hapticNotification('warning')
      setErrors({ title: 'Esta meta ya no está activa. Vuelve a Metas para revisarla.' })
      return
    }
    const trimmedDate = targetDate.trim()
    const next: GoalErrors = {}
    if (!title.trim()) next.title = 'Ponle un nombre a la meta.'
    if (!Number.isFinite(targetAmount) || targetAmount <= 0)
      next.amount = 'El monto objetivo debe ser mayor a $0.'
    if (trimmedDate && !isValidISODateInput(trimmedDate)) next.date = 'Elige una fecha válida.'
    setErrors(next)
    if (next.title || next.amount || next.date) {
      hapticNotification('warning')
      if (next.title) titleRef.current?.focus()
      else if (next.amount) targetRef.current?.focus()
      return
    }

    submittingRef.current = true
    if (existing !== undefined) {
      const result = updateGoal(existing.goal.id, {
        title,
        targetAmount,
        targetDateISO: trimmedDate || undefined,
      })
      if (!result.ok) {
        submittingRef.current = false
        hapticNotification('error')
        setErrors({ title: result.error })
        return
      }
      hapticNotification('success')
      clearDraft()
      navigation.goBack()
      return
    }

    const result = createGoal({
      title,
      targetAmount,
      ...(trimmedDate.length > 0 ? { targetDateISO: trimmedDate } : {}),
    })
    if (!result.ok) {
      submittingRef.current = false
      hapticNotification('error')
      setErrors({ title: result.error })
      return
    }
    hapticNotification('success')
    clearDraft()
    navigation.goBack()
  }

  const handleContribute = () => {
    if (existing === undefined || contributingRef.current) return
    setLastContribution(0)
    if (!Number.isFinite(contribution) || contribution <= 0) {
      hapticNotification('warning')
      setContributionError('El aporte debe ser mayor a $0.')
      contributionRef.current?.focus()
      return
    }
    contributingRef.current = true
    const result = contributeToGoal(existing.goal.id, contribution)
    if (!result.ok) {
      contributingRef.current = false
      hapticNotification('error')
      setContributionError(result.error ?? 'No se pudo apartar el dinero.')
      return
    }
    hapticNotification('success')
    if (contributionOnly) {
      clearDraft()
      close()
      return
    }
    contributingRef.current = false
    setContributionError(undefined)
    setLastContribution(contribution)
    setContribution(0)
    contributionRef.current?.blur()
    setAdding(false)
  }

  const cycle = usePayCycle()
  const [editingName, setEditingName] = useState(!existing)
  const [adding, setAdding] = useState(false)
  const linked = !!existing?.goal.vehicleRuleId
  const linkedPocket = existing?.goal.pocketId
    ? state.pockets.find((item) => item.id === existing.goal.pocketId && !item.archived)
    : undefined
  const openLinkedVehicleRule = () => {
    const vehicleRuleId = existing?.goal.vehicleRuleId
    if (!vehicleRuleId) return
    navigation.goBack()
    setTimeout(() => {
      markExplicitSubPageNavigation()
      const target = {
        screen: 'PlanTab' as const,
        params: {
          screen: 'MotoDetalleSheet' as const,
          params: { ruleId: vehicleRuleId },
          initial: false,
          pop: true,
        },
      }
      navigation.navigate('MainTabs', target)
    }, DEEP_LINK_DELAY_MS)
  }
  const openLinkedPocket = () => {
    if (!linkedPocket) return
    const pocketId = linkedPocket.id
    navigation.goBack()
    setTimeout(() => {
      markExplicitSubPageNavigation()
      const target = {
        screen: 'PlataTab' as const,
        params: {
          screen: 'BolsilloDetalle' as const,
          params: { pocketId },
          initial: false,
          pop: true,
        },
      }
      navigation.navigate('MainTabs', target)
    }, DEEP_LINK_DELAY_MS)
  }
  const { balance, saved, remaining, progress } = goalFunding(
    existing?.pocket,
    targetAmount,
    linked,
  )
  const periods = cycle.upcomingPaydaysISO.filter(
    (day) => day > todayISO && day <= targetDate,
  ).length
  const urgent = linked ? existing?.paydaysRemaining === 0 : !periods
  const amount =
    linked && !urgent ? (existing?.requiredPerPayday ?? 0) : remaining / Math.max(1, periods)
  const contributionInput = (
    <MoneyInput
      ref={contributionRef}
      error={contributionError}
      label="Apartar ahora"
      value={contribution}
      onChangeValue={(value) => {
        setContribution(value)
        setContributionError(undefined)
        setLastContribution(0)
      }}
      hint={
        contributionOnly
          ? 'El dinero saldrá de tu cuenta operativa una sola vez.'
          : 'Sale de tu cuenta operativa al apartar. El aporte se conserva aunque cierres la meta sin guardar.'
      }
    />
  )
  if (contributionOnly) {
    return (
      <SheetFormLayout
        title="Apartar dinero"
        onClose={close}
        recovery={recovery}
        footer={
          <Button
            title="Confirmar aporte"
            fullWidth
            disabled={!existing || !contribution}
            onPress={handleContribute}
          />
        }
      >
        {existing ? (
          <View layout={{ gap: spacing.md }}>
            <PlanAmount
              label={existing.goal.title}
              value={formatCOP(balance + contribution)}
              hint={`Saldo después del aporte · Meta de ${formatCOP(existing.target)}`}
            />
            {contributionInput}
          </View>
        ) : (
          <InlineNotice tone="error" message="Esta meta ya no está activa." />
        )}
      </SheetFormLayout>
    )
  }
  return (
    <SheetFormLayout
      title={context === 'calendar' ? 'Elegir fecha' : existing ? 'Editar meta' : 'Nueva meta'}
      onClose={close}
      leftAction={
        context === 'calendar' ? (
          <SheetBackButton label="Volver a la meta" onPress={() => setContext('form')} />
        ) : undefined
      }
      recovery={context === 'form' && recovery}
      footer={
        context === 'calendar' ? undefined : (
          <Button
            title={existing ? 'Guardar cambios' : 'Crear meta'}
            fullWidth
            onPress={handleSave}
          />
        )
      }
    >
      {context === 'calendar' ? (
        <EnteringView key="calendar">
          <MovementCalendar
            value={isValidISODateInput(targetDate) ? targetDate : todayISO}
            today={todayISO}
            onMonthChange={() => setCalendarRevision((revision) => revision + 1)}
            onSelect={(date) => {
              setTargetDate(date)
              setErrors((previous) => ({ ...previous, date: undefined }))
              setContext('form')
            }}
          />
        </EnteringView>
      ) : (
        <EnteringView key="form" layout={{ gap: spacing.lg }}>
          <PlanAmount
            label={
              targetDate
                ? urgent && remaining
                  ? 'Completa hoy'
                  : 'Aporte por cobro'
                : balance < 0
                  ? 'Falta por aportar'
                  : 'Falta por ahorrar'
            }
            value={formatCOP(Math.ceil(amount))}
            hint={existing?.vehicleAdvice}
          />
          {!editingName && !errors.title ? (
            <PlanLine
              icon={linked ? 'moto' : 'target'}
              title={title}
              subtitle="Nombre de la meta"
              onPress={() => setEditingName(true)}
            />
          ) : (
            <TextField
              inputRef={titleRef}
              error={errors.title}
              label="Nombre de la meta *"
              value={title}
              onChangeText={(value) => {
                setTitle(value)
                setErrors((previous) => ({ ...previous, title: undefined }))
              }}
              placeholder="Ej. Moto, viaje, fondo de emergencia"
            />
          )}

          {existing?.goal.vehicleRuleId ? (
            <View layout={{ gap: spacing.sm }}>
              <Text color={colors.onSurfaceVariant}>
                El monto y la fecha de esta meta se ajustan desde el gasto en Mi moto.
              </Text>
              <Button
                title="Ver gasto en Mi moto"
                variant="tonal"
                fullWidth
                onPress={openLinkedVehicleRule}
              />
            </View>
          ) : (
            <>
              <MoneyInput
                label="¿Cuánto quieres ahorrar? *"
                ref={targetRef}
                error={errors.amount}
                value={targetAmount}
                onChangeValue={(value) => {
                  setTargetAmount(value)
                  setErrors((previous) => ({ ...previous, amount: undefined }))
                }}
              />

              <MovementDateField
                label="Fecha objetivo (opcional)"
                value={targetDate}
                error={errors.date}
                placeholder="Sin fecha objetivo"
                hint="Si la dejas vacía, calculamos el aporte cuando definas una fecha."
                actions={
                  targetDate
                    ? [
                        {
                          label: 'Sin fecha objetivo',
                          onPress: () => {
                            setTargetDate('')
                            setErrors((previous) => ({ ...previous, date: undefined }))
                          },
                        },
                      ]
                    : []
                }
                open={targetDate ? dateActionsOpen : false}
                onToggle={targetDate ? () => setDateActionsOpen((value) => !value) : () => {}}
                onCalendar={() => {
                  setDateActionsOpen(false)
                  setContext('calendar')
                }}
              />
            </>
          )}
          {existing !== undefined ? (
            <>
              <View layout={{ gap: spacing.sm }}>
                <View layout={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text {...typography.titleLg} color={colors.onSurface}>
                    Avance
                  </Text>
                  <Text {...typography.titleMd} color={colors.primary}>
                    {`${Math.round(progress * 100)} %`}
                  </Text>
                </View>
                <ProgressBar value={progress} />
                <PlanLine
                  icon="piggyBank"
                  title={balance < 0 ? 'Saldo del bolsillo' : 'Ahorrado'}
                  value={formatCOP(balance < 0 ? balance : saved)}
                />
                <PlanLine icon="target" title="Falta" value={formatCOP(remaining)} />
                {linkedPocket ? (
                  <PlanLine
                    icon="wallet"
                    title="Ver bolsillo"
                    subtitle={linkedPocket.name}
                    onPress={openLinkedPocket}
                  />
                ) : null}
              </View>
              {adding || contribution > 0 ? (
                <EnteringView key="contribute-form" layout={{ gap: spacing.lg }}>
                  {contributionInput}
                  <Button title="Confirmar aporte" variant="tonal" onPress={handleContribute} />
                </EnteringView>
              ) : (
                <EnteringView key="contribute-button">
                  <Button
                    title="+  Apartar en la meta"
                    variant="tonal"
                    onPress={() => {
                      setLastContribution(0)
                      setContribution(targetDate ? Math.ceil(amount) : 0)
                      setAdding(true)
                    }}
                  />
                </EnteringView>
              )}
              {lastContribution > 0 ? (
                <InlineNotice
                  tone="success"
                  message={`Apartaste ${formatCOP(lastContribution)} en la meta.`}
                />
              ) : null}
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              {linkedPocket ? (
                <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                  {`Al archivar la meta, el dinero permanece en «${linkedPocket.name}». Puedes encontrarlo en Plata; deja de estar reservado como meta.`}
                </Text>
              ) : null}
              <DangerAction
                title="Archivar meta"
                onConfirm={() => {
                  archiveGoal(existing.goal.id)
                  clearDraft()
                  navigation.goBack()
                }}
              />
            </>
          ) : null}
        </EnteringView>
      )}
    </SheetFormLayout>
  )
}
