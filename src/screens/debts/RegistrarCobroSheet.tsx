import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  EnteringView,
  InlineNotice,
  SelectField,
  SheetFormLayout,
} from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { type CollectionSplit, suggestSplit } from '../../domain/collectionSplit'
import { formatCOP } from '../../domain/format'
import {
  groupReceivablesByDebtor,
  normalizeDebtorKey,
  receivableCollectedAmount,
  receivableCollectionChipAmounts,
  receivableCollectionError,
  receivableHalfAmount,
  receivableRemainingAmount,
} from '../../domain/receivable'
import type { Receivable } from '../../domain/types'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState, useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetBack } from '../useSheetDraft'
import { CollectionChoice } from './CollectionChoice'
import { CollectionSplitEditor, isCompleteSplit } from './CollectionSplitEditor'
import { publishReceivableCollectionNotice } from './receivableNotice'
import { receivableMediumDate, receivableShortDate } from './receivablePresentation'

function initialAccountId(
  pending: readonly Receivable[],
  requestedId: string | undefined,
  todayISO: string,
): string {
  if (requestedId) {
    const requested = pending.find((item) => item.id === requestedId)
    if (requested) return requested.id
  }
  const overdue = pending.find((item) => item.expectedDateISO < todayISO)
  if (overdue) return overdue.id
  return pending[0]?.id ?? ''
}

function chipLabel(candidate: number, remaining: number): string {
  if (candidate === remaining) return `Saldo completo ${formatCOP(candidate)}`
  if (candidate === receivableHalfAmount(remaining)) return `La mitad ${formatCOP(candidate)}`
  return formatCOP(candidate)
}

interface AmountChipProps {
  amount: number
  label: string
  selected: boolean
  onPress: () => void
}

function AmountChip({ amount, label, selected, onPress }: AmountChipProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({ onPress })
  useAccessibility(viewRef, `Cobrar ${formatCOP(amount)}`, 'button', true, selected, onPress)
  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        minHeight: 44,
        paddingHorizontal: spacing.lg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      style={{
        background: selected ? colors.primaryContainer : colors.surfaceContainer,
        cornerRadius: radii.full,
      }}
    >
      <Text
        color={selected ? colors.onPrimaryContainer : colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight="semibold"
      >
        {label}
      </Text>
    </View>
  )
}

export function RegistrarCobroSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'RegistrarCobroSheet'>>()
  const { params } = useRoute<ScreenRouteProp<RootStackParamList, 'RegistrarCobroSheet'>>()
  const close = useSheetBack(navigation)
  const state = useFinancialState()
  const todayISO = useTodayISO()
  const { recordReceivableCollection, recordCollectionSplit } = useFinancialActions()
  const submitting = useRef(false)
  const { colors, fonts, radii, spacing, typography } = useTheme()

  const groups = useMemo(
    () => groupReceivablesByDebtor(state.receivables, todayISO),
    [state.receivables, todayISO],
  )
  const routeReceivable = params.receivableId
    ? state.receivables.find((item) => item.id === params.receivableId)
    : undefined
  const debtorKey = params.debtorKey
    ? normalizeDebtorKey(params.debtorKey)
    : routeReceivable
      ? normalizeDebtorKey(routeReceivable.debtor)
      : undefined
  const group = debtorKey ? groups.find((item) => item.key === debtorKey) : undefined
  const pending = useMemo(
    () =>
      group ? group.pendingReceivables.filter((item) => receivableRemainingAmount(item) > 0) : [],
    [group],
  )
  const totalRemaining = pending.reduce((sum, item) => sum + receivableRemainingAmount(item), 0)
  const initialId =
    pending.length > 1 && !params.receivableId
      ? ''
      : initialAccountId(pending, params.receivableId, todayISO)
  const initialAccount = pending.find((item) => item.id === initialId)
  const [selectedId, setSelectedId] = useState(initialId)
  const [amount, setAmount] = useState(
    initialAccount ? receivableRemainingAmount(initialAccount) : totalRemaining,
  )
  const splitMode = selectedId === '' && pending.length > 1
  const [split, setSplit] = useState<CollectionSplit | undefined>(() =>
    splitMode ? suggestSplit(pending, amount) : undefined,
  )
  const [affectsCash, setAffectsCash] = useState(true)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const selectedExists = splitMode || pending.some((item) => item.id === selectedId)

  useEffect(() => {
    if (selectedExists) return
    const fallbackId = initialAccountId(pending, undefined, todayISO)
    const fallback = pending.find((item) => item.id === fallbackId)
    if (!fallback) return
    setSelectedId(fallback.id)
    setAmount(receivableRemainingAmount(fallback))
    setSubmitError(null)
  }, [pending, selectedExists, todayISO])

  const selected = pending.find((item) => item.id === selectedId) ?? pending[0]
  if (!selected) {
    return (
      <SheetFormLayout title="Registrar cobro" onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          No hay cuentas pendientes por cobrar para este deudor.
        </Text>
        <Button title="Cerrar" onPress={close} />
      </SheetFormLayout>
    )
  }

  const remaining = splitMode ? totalRemaining : receivableRemainingAmount(selected)
  const collected = receivableCollectedAmount(selected)
  const error = splitMode && amount > 0 ? null : receivableCollectionError(amount, remaining)
  const ready = !error && (!splitMode || isCompleteSplit(pending, amount, split))
  const isOverdue = selected.expectedDateISO < todayISO
  const debtorName = group?.debtor ?? selected.debtor
  const saldoText = formatCOP(remaining)
  const saldoScale = saldoText.length <= 10 ? typography.displayLgMobile : typography.headlineLg
  const chips = receivableCollectionChipAmounts(remaining)
  const options = pending.map((item) => {
    const itemRemaining = receivableRemainingAmount(item)
    const itemOverdue = item.expectedDateISO < todayISO
    return {
      value: item.id,
      label: item.title,
      detail: `${itemOverdue ? 'Vencida el' : 'Vence el'} ${receivableShortDate(item.expectedDateISO)} · ${formatCOP(itemRemaining)}`,
    }
  })
  if (pending.length > 1)
    options.unshift({ value: '', label: 'Todas las cuentas', detail: formatCOP(totalRemaining) })

  let resultTitle: string
  let resultDetail: string
  let resultTitleColor = colors.onSurface
  let resultClass: 'empty' | 'over' | 'error' | 'complete' | 'partial'
  if (error) {
    if (amount <= 0) {
      resultClass = 'empty'
      resultTitle = 'Ingresa un monto'
      resultDetail = 'Escribe cuánto cobras en este abono y el resultado se actualiza aquí.'
    } else if (amount > remaining) {
      resultClass = 'over'
      resultTitle = `No puede superar el saldo de ${formatCOP(remaining)}`
      resultDetail = `El saldo por cobrar de ${selected.title} es ${formatCOP(remaining)}. Ajusta el monto para continuar.`
      resultTitleColor = colors.error
    } else {
      resultClass = 'error'
      resultTitle = error
      resultDetail = 'Ajusta el monto para continuar.'
    }
  } else if (amount === remaining) {
    resultClass = 'complete'
    resultTitle = 'La cuenta quedará cobrada'
    resultDetail = `Abonas los ${formatCOP(amount)} restantes. ${selected.title} pasa a Cobrado.`
  } else {
    resultClass = 'partial'
    resultTitle = `Quedará por cobrar ${formatCOP(remaining - amount)}`
    resultDetail = `Abonas ${formatCOP(amount)} a ${selected.title}. El faltante baja de ${formatCOP(remaining)} a ${formatCOP(remaining - amount)}.`
  }

  const handleSelectAccount = (nextId: string) => {
    if (nextId === selectedId) return
    if (!nextId && pending.length > 1) {
      setSelectedId('')
      setAmount(totalRemaining)
      setSplit(suggestSplit(pending, totalRemaining))
      setSubmitError(null)
      return
    }
    const next = pending.find((item) => item.id === nextId)
    if (!next) return
    setSelectedId(nextId)
    setAmount(receivableRemainingAmount(next))
    setSubmitError(null)
  }

  const confirm = () => {
    if (!ready || submitting.current || (splitMode && !split)) return
    submitting.current = true
    const singleId = splitMode ? split?.allocations[0]?.receivableId : selected.id
    const result =
      splitMode && split && (split.allocations.length > 1 || split.extraIncome)
        ? recordCollectionSplit({ ...split, amount, affectsCash, dateISO: todayISO })
        : recordReceivableCollection({
            receivableId: singleId ?? selected.id,
            amount,
            affectsCash,
            dateISO: todayISO,
          })
    if (!result.ok) {
      submitting.current = false
      hapticNotification('error')
      setSubmitError(result.error ?? 'No se pudo registrar el cobro.')
      return
    }
    hapticNotification('success')
    publishReceivableCollectionNotice(
      normalizeDebtorKey(selected.debtor),
      'appliedAmount' in result ? result.appliedAmount : amount,
      affectsCash,
    )
    if (params.origin === 'account') {
      navigation.pop(2)
    } else {
      navigation.goBack()
    }
  }

  return (
    <SheetFormLayout
      title="Registrar cobro"
      onClose={close}
      footerPlacement="fixed"
      footer={
        <View layout={{ gap: spacing.xs }}>
          <Button
            title={`Registrar cobro de ${formatCOP(Math.max(0, amount))}`}
            fullWidth
            disabled={!ready}
            leftIcon={
              <Icon
                name="check"
                resizeMode="contain"
                layout={{ width: 18, height: 18 }}
                style={{ tintColor: colors.onPrimary }}
              />
            }
            onPress={confirm}
          />
          <Button title="Cancelar" variant="ghost" fullWidth onPress={close} />
        </View>
      }
    >
      <View layout={{ gap: spacing.xs }}>
        <Text {...typography.bodyMd} color={colors.onSurface}>
          {splitMode
            ? `${debtorName} · ${pending.length} cuentas`
            : `${debtorName} · ${selected.title}`}
        </Text>
        <Text
          {...typography.labelMd}
          color={colors.onSurfaceVariant}
          fontWeight="semibold"
          layout={{ marginTop: spacing.sm }}
        >
          SALDO POR COBRAR
        </Text>
        <Text
          fontSize={saldoScale.fontSize}
          lineHeight={saldoScale.lineHeight}
          font={fonts.tabularBold}
          color={colors.onSurface}
        >
          {saldoText}
        </Text>
        {!splitMode ? (
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.xs }}>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {`Abonado ${formatCOP(collected)} de ${formatCOP(selected.amount)} · `}
            </Text>
            <Text {...typography.bodySm} color={isOverdue ? colors.error : colors.onSurfaceVariant}>
              {`${isOverdue ? 'Vencida el' : 'Vence el'} ${receivableShortDate(selected.expectedDateISO)}`}
            </Text>
          </View>
        ) : null}
      </View>

      {pending.length > 1 ? (
        <SelectField
          label="Cuenta"
          accessibilityLabel="Cuenta a cobrar"
          options={options}
          value={selectedId}
          onChange={handleSelectAccount}
        />
      ) : null}

      <View layout={{ gap: spacing.xs }}>
        <MoneyInput
          label="Monto del cobro"
          accessibilityLabel="Monto del cobro"
          accessibilityIdentifier="receivable-collection-amount"
          value={amount}
          onChangeValue={(value) => {
            setAmount(value)
            if (splitMode) setSplit(suggestSplit(pending, value))
            setSubmitError(null)
          }}
          hint={
            !error && !splitMode
              ? `Hasta ${formatCOP(remaining)} · Escribe otro monto para registrar un abono parcial.`
              : undefined
          }
          error={error ?? undefined}
        />
        {!splitMode ? (
          <View
            layout={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: spacing.sm,
              marginTop: spacing.xs,
            }}
          >
            {chips.map((candidate) => (
              <AmountChip
                key={candidate}
                amount={candidate}
                label={chipLabel(candidate, remaining)}
                selected={amount === candidate}
                onPress={() => {
                  setAmount(candidate)
                  setSubmitError(null)
                }}
              />
            ))}
          </View>
        ) : null}
      </View>

      {splitMode ? (
        <CollectionSplitEditor
          receivables={pending}
          amount={amount}
          value={split}
          onChange={(next) => {
            setSplit(next)
            setSubmitError(null)
          }}
        />
      ) : (
        <EnteringView key={resultClass}>
          <View
            layout={{ gap: spacing.xxs, padding: spacing.lg }}
            style={{ background: colors.surfaceContainerLow, cornerRadius: radii.lg }}
          >
            <Text {...typography.titleMd} color={resultTitleColor}>
              {resultTitle}
            </Text>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              {resultDetail}
            </Text>
          </View>
        </EnteringView>
      )}

      <View layout={{ gap: spacing.xs }}>
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            minHeight: 48,
            paddingBottom: spacing.sm,
          }}
        >
          <View layout={{ flex: 1, gap: spacing.xxs }}>
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              Fecha del cobro
            </Text>
            <Text {...typography.bodyMd} color={colors.onSurface} fontWeight="semibold">
              {`Hoy · ${receivableMediumDate(todayISO)}`}
            </Text>
          </View>
          <Icon
            name="calendar"
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: colors.onSurfaceVariant }}
          />
        </View>
        <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
      </View>

      <View layout={{ gap: spacing.sm }}>
        <Text {...typography.labelMd} color={colors.onSurface}>
          ¿Ese dinero ya está incluido en el saldo?
        </Text>
        <CollectionChoice
          title="Aún no"
          detail={`Sumar ${formatCOP(Math.max(0, amount))} a la cuenta operativa.`}
          selected={affectsCash}
          onPress={() => setAffectsCash(true)}
        />
        <CollectionChoice
          title="Sí, ya está incluido"
          detail="Marcar cobrado sin volver a sumarlo."
          selected={!affectsCash}
          onPress={() => setAffectsCash(false)}
        />
      </View>

      {submitError ? <InlineNotice tone="error" message={submitError} /> : null}
    </SheetFormLayout>
  )
}
