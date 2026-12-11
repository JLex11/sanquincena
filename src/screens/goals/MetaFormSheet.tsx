import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useLayoutEffect, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Button, Card, isValidISODateInput, SheetFormLayout, TextField } from '../../components/ui'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { formatCOP } from '../../domain/format'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useGoalProgress, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { BackToMovement, MovementCalendar, MovementDateField } from '../movements/MovementPickers'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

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
  const [error, setError] = useState<string | null>(null)
  const [context, setContext] = useState<'form' | 'calendar'>('form')
  const [dateActionsOpen, setDateActionsOpen] = useState(false)
  const [, setCalendarRevision] = useState(0)

  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: context === 'form' ? undefined : () => setContext('form'),
    })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [context, navigation])

  const handleSave = () => {
    setError(null)
    if (title.trim().length === 0) {
      setError('Ponle un nombre a la meta.')
      return
    }
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      setError('El monto objetivo debe ser mayor a $0.')
      return
    }
    const trimmedDate = targetDate.trim()
    if (trimmedDate.length > 0 && !ISO_DATE_RE.test(trimmedDate)) {
      setError('La fecha debe tener el formato AAAA-MM-DD.')
      return
    }

    if (existing !== undefined) {
      const result = updateGoal(existing.goal.id, {
        title,
        targetAmount,
        ...(trimmedDate.length > 0 ? { targetDateISO: trimmedDate } : {}),
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      navigation.goBack()
      return
    }

    const result = createGoal({
      title,
      targetAmount,
      ...(trimmedDate.length > 0 ? { targetDateISO: trimmedDate } : {}),
    })
    if (!result.ok) {
      setError(result.error)
      return
    }
    navigation.goBack()
  }

  const handleContribute = () => {
    if (existing === undefined) return
    setError(null)
    if (!Number.isFinite(contribution) || contribution <= 0) {
      setError('El aporte debe ser mayor a $0.')
      return
    }
    const result = contributeToGoal(existing.goal.id, contribution)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo apartar el dinero.')
      return
    }
    navigation.goBack()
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
      onClose={() => (context === 'calendar' ? setContext('form') : navigation.goBack())}
      rightAction={
        context === 'calendar' ? (
          <BackToMovement label="Volver a la meta" onPress={() => setContext('form')} />
        ) : undefined
      }
      footer={
        context === 'calendar' ? undefined : (
          <View layout={{ gap: spacing.sm }}>
            {error !== null ? (
              <Text
                color={colors.error}
                fontSize={typography.bodySm.fontSize}
                lineHeight={typography.bodySm.lineHeight}
              >
                {error}
              </Text>
            ) : null}
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Cancelar"
                variant="secondary"
                layout={{ flex: 1 }}
                onPress={() => navigation.goBack()}
              />
              <Button
                title={existing !== undefined ? 'Guardar cambios' : 'Crear meta'}
                variant="primary"
                layout={{ flex: 1 }}
                onPress={handleSave}
              />
            </View>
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
                  {existing.paydaysRemaining !== null && existing.paydaysRemaining > 0
                    ? `Aparta ${formatCOP(existing.requiredPerPayday)} en cada pago para llegar a tiempo.`
                    : `Te faltan ${formatCOP(existing.remaining)} para completarla.`}
                </Text>
              ) : null}
            </Card>
          ) : null}

          <TextField
            label="Nombre de la meta"
            value={title}
            onChangeText={setTitle}
            placeholder="Ej. Moto, viaje, fondo de emergencia"
          />

          <MoneyInput
            label="¿Cuánto quieres ahorrar?"
            value={targetAmount}
            onChangeValue={setTargetAmount}
          />

          <MovementDateField
            label="Fecha objetivo (opcional)"
            value={targetDate}
            placeholder="Sin fecha objetivo"
            hint="Si la dejas vacía, calculamos el aporte cuando definas una fecha."
            actions={
              targetDate ? [{ label: 'Sin fecha objetivo', onPress: () => setTargetDate('') }] : []
            }
            open={targetDate ? dateActionsOpen : false}
            onToggle={targetDate ? () => setDateActionsOpen((value) => !value) : () => {}}
            onCalendar={() => {
              setDateActionsOpen(false)
              setContext('calendar')
            }}
          />

          {existing !== undefined ? (
            <>
              <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
              <MoneyInput
                label="Apartar ahora"
                value={contribution}
                onChangeValue={setContribution}
                hint="Se mueve de tu cuenta operativa al bolsillo de la meta."
              />
              <Button title="Apartar en la meta" variant="tonal" onPress={handleContribute} />
              <Button
                title="Archivar meta"
                variant="destructiveGhost"
                onPress={() => {
                  archiveGoal(existing.goal.id)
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
