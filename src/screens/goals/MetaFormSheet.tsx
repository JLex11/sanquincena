import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, type TextInputRef, View } from 'nitro-ui-renderer'
import { useCallback, useRef, useState } from 'react'
import { MoneyInput, type MoneyInputHandle } from '../../components/MoneyInput'
import {
  Button,
  Card,
  DangerAction,
  FormChapter,
  isValidISODateInput,
  SheetBackButton,
  SheetFormLayout,
  TextField,
} from '../../components/ui'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { formatCOP } from '../../domain/format'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useGoalProgress, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MovementCalendar, MovementDateField } from '../movements/MovementPickers'

import { useSheetBack, useSheetDraft } from '../useSheetDraft'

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
  const goals = useGoalProgress()
  const { colors, spacing, typography } = useTheme()
  const goalId = route.params?.goalId
  const existing = goalId !== undefined ? goals.find((item) => item.goal.id === goalId) : undefined
  const prefill = existing === undefined ? route.params?.prefill : undefined

  const [title, setTitle] = useState(existing?.goal.title ?? prefill?.title ?? '')
  const [targetAmount, setTargetAmount] = useState(
    existing?.goal.targetAmount ?? prefill?.targetAmount ?? 0,
  )
  const [targetDate, setTargetDate] = useState(
    existing?.goal.targetDateISO ?? prefill?.targetDateISO ?? '',
  )
  const [contribution, setContribution] = useState(0)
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
    `goal:${goalId ?? 'new'}:${JSON.stringify(prefill)}`,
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

  const handleSave = () => {
    const trimmedDate = targetDate.trim()
    const next: GoalErrors = {}
    if (!title.trim()) next.title = 'Ponle un nombre a la meta.'
    if (!Number.isFinite(targetAmount) || targetAmount <= 0)
      next.amount = 'El monto objetivo debe ser mayor a $0.'
    if (trimmedDate && !isValidISODateInput(trimmedDate)) next.date = 'Elige una fecha válida.'
    setErrors(next)
    if (next.title || next.amount || next.date) {
      if (next.title) titleRef.current?.focus()
      else if (next.amount) targetRef.current?.focus()
      return
    }

    if (existing !== undefined) {
      const result = updateGoal(existing.goal.id, {
        title,
        targetAmount,
        targetDateISO: trimmedDate || undefined,
      })
      if (!result.ok) {
        setErrors({ title: result.error })
        return
      }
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
      setErrors({ title: result.error })
      return
    }
    clearDraft()
    navigation.goBack()
  }

  const handleContribute = () => {
    if (existing === undefined) return
    setLastContribution(0)
    if (!Number.isFinite(contribution) || contribution <= 0) {
      setContributionError('El aporte debe ser mayor a $0.')
      contributionRef.current?.focus()
      return
    }
    const result = contributeToGoal(existing.goal.id, contribution)
    if (!result.ok) {
      setContributionError(result.error ?? 'No se pudo apartar el dinero.')
      return
    }
    setContributionError(undefined)
    setLastContribution(contribution)
    setContribution(0)
    contributionRef.current?.blur()
  }

  return (
    <SheetFormLayout
      title={
        context === 'calendar' ? 'Elegir fecha' : existing !== undefined ? 'Tu meta' : 'Nueva meta'
      }
      subtitle={
        context === 'calendar'
          ? undefined
          : existing !== undefined
            ? 'Ajusta el objetivo o aparta dinero desde tu cuenta operativa.'
            : 'Define cuánto quieres ahorrar y para cuándo.'
      }
      onClose={close}
      leftAction={
        context === 'calendar' ? (
          <SheetBackButton label="Volver a la meta" onPress={() => setContext('form')} />
        ) : undefined
      }
      recovery={context === 'form' && recovery}
      footer={
        context === 'calendar' ? undefined : (
          <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title="Cancelar" variant="secondary" onPress={close} />
            <Button
              title={existing !== undefined ? 'Guardar cambios' : 'Crear meta'}
              variant="primary"
              layout={{ flex: 1 }}
              onPress={handleSave}
            />
          </View>
        )
      }
    >
      {context === 'calendar' ? (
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
      ) : (
        <View layout={{ gap: spacing.lg }}>
          {existing !== undefined ? (
            <Card variant="low" padding={spacing.lg} layout={{ gap: spacing.sm }}>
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
                  layout={{ flexShrink: 1 }}
                  fontSize={typography.titleMd.fontSize}
                  lineHeight={typography.titleMd.lineHeight}
                  fontWeight={typography.titleMd.fontWeight}
                >
                  {formatCOP(existing.saved)} de {formatCOP(existing.target)}
                </Text>
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.labelMd.fontSize}
                  lineHeight={typography.labelMd.lineHeight}
                >
                  {`${Math.round(existing.progress * 100)}%`}
                </Text>
              </View>
              <ProgressBar
                value={existing.progress}
                tone={existing.onTrack ? 'primary' : 'warning'}
              />
              {existing.requiredPerPayday !== null && existing.remaining > 0 ? (
                <Text
                  color={colors.onSurfaceVariant}
                  fontSize={typography.bodySm.fontSize}
                  lineHeight={typography.bodySm.lineHeight}
                >
                  {existing.vehicleAdvice
                    ? existing.vehicleAdvice
                    : existing.paydaysRemaining !== null && existing.paydaysRemaining > 0
                      ? `Aparta ${formatCOP(existing.requiredPerPayday)} en cada pago para llegar a tiempo.`
                      : `Te faltan ${formatCOP(existing.remaining)} para completarla.`}
                </Text>
              ) : null}
            </Card>
          ) : null}

          <FormChapter title="Tu meta" />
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

          {existing?.goal.vehicleRuleId ? (
            <Text color={colors.onSurfaceVariant}>
              El monto y la fecha de esta meta se ajustan desde el gasto en Mi moto.
            </Text>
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
              <FormChapter title="Avance" />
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
                hint="Sale de tu cuenta operativa al apartar. El aporte se conserva aunque cierres la meta sin guardar."
              />
              <Button title="Apartar en la meta" variant="tonal" onPress={handleContribute} />
              {lastContribution > 0 ? (
                <Text
                  {...typography.bodySm}
                  color={colors.primary}
                >{`Apartaste ${formatCOP(lastContribution)} en la meta.`}</Text>
              ) : null}
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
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
        </View>
      )}
    </SheetFormLayout>
  )
}
