import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import {
  Button,
  EnteringView,
  InlineNotice,
  SelectField,
  SheetFormLayout,
} from '../../components/ui'
import { PlanAmount, PlanLine } from '../../components/ui/PlanSummary'
import {
  type DebtSplitDetail,
  debtSplitDetail,
  linkedSplitDetail,
} from '../../domain/debtSplitCorrection'
import { formatCOP, formatSpanishDate } from '../../domain/format'
import { pocketName } from '../../domain/pockets'
import { hapticNotification } from '../../native/haptics'
import type {
  RootStackParamList,
  ScreenRouteProp,
  StackNavigationProp,
} from '../../navigation/types'
import { useFinancialActions, useFinancialState } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { useSheetBack } from '../useSheetDraft'

export function RepartoDeudaSheet() {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, 'RepartoDeudaSheet'>>()
  const { params } = useRoute<ScreenRouteProp<RootStackParamList, 'RepartoDeudaSheet'>>()
  const close = useSheetBack(navigation)
  const state = useFinancialState()
  const { colors, typography } = useTheme()
  const detail = useMemo(
    () =>
      'groupId' in params
        ? debtSplitDetail(state, params.groupId)
        : linkedSplitDetail(state, params.linkedEntryIds),
    [params, state],
  )
  if (!detail)
    return (
      <SheetFormLayout title="Reparto de la transferencia" onClose={close}>
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          Este reparto ya no está disponible.
        </Text>
        <Button title="Cerrar" fullWidth onPress={close} />
      </SheetFormLayout>
    )
  return (
    <SplitReview
      detail={detail}
      origin={
        detail.pocketId
          ? pocketName(state, detail.pocketId)
          : 'groupId' in params
            ? 'Incluido en el saldo'
            : undefined
      }
      close={close}
    />
  )
}

function SplitReview({
  detail,
  origin,
  close,
}: {
  detail: DebtSplitDetail
  origin?: string
  close: () => void
}) {
  const { colors, typography, spacing } = useTheme()
  const { correctDebtSplit } = useFinancialActions()
  const [history, showHistory] = useState(false)
  const [draft, setDraft] = useState<{ version: string; amounts: Map<string, number> }>()
  const [error, setError] = useState<string>()
  const saving = useRef(false)
  const stale = !!draft && draft.version !== detail.version
  const rows = [
    ...detail.parts,
    ...detail.alternatives.filter((row) => draft?.amounts.has(row.debtId)),
  ]
  const remaining =
    detail.total -
    (draft ? [...draft.amounts.values()].reduce((sum, n) => sum + n, 0) : detail.total)
  const changed =
    !!draft && detail.parts.some((row) => draft.amounts.get(row.debtId) !== row.amount)
  const invalid = rows.some((row) => (draft?.amounts.get(row.debtId) ?? 0) > row.maximum)
  const available = detail.alternatives.filter((row) => !draft?.amounts.has(row.debtId))
  const warning = stale
    ? 'El reparto cambió. Cancela la edición para revisarlo.'
    : (detail.blocked ?? error)
  const canSave = changed && !invalid && !stale && !detail.blocked && remaining === 0
  const remainingMessage =
    remaining > 0
      ? `Faltan por repartir ${formatCOP(remaining)}`
      : remaining < 0
        ? `Sobran ${formatCOP(-remaining)}`
        : 'El saldo de tus bolsillos no cambiará.'
  function edit() {
    setError(undefined)
    setDraft({
      version: detail.version,
      amounts: new Map(detail.parts.map((row) => [row.debtId, row.amount])),
    })
  }
  function change(id: string, amount: number) {
    setError(undefined)
    setDraft((prev) => prev && { ...prev, amounts: new Map(prev.amounts).set(id, amount) })
  }
  function save() {
    if (!draft || !canSave || saving.current) return
    saving.current = true
    const result = correctDebtSplit({
      groupId: detail.groupId,
      version: draft.version,
      parts: [...draft.amounts]
        .filter(([, amount]) => amount > 0)
        .map(([debtId, amount]) => ({ debtId, amount })),
    })
    saving.current = false
    if (!result.ok) {
      hapticNotification('error')
      setError(result.error ?? 'No se pudo guardar el reparto.')
      return
    }
    hapticNotification('success')
    setDraft(undefined)
    showHistory(false)
  }
  function cancel() {
    setError(undefined)
    setDraft(undefined)
  }
  return (
    <SheetFormLayout
      title={draft ? 'Corregir reparto' : 'Reparto de la transferencia'}
      onClose={close}
      footerPlacement="fixed"
      footer={
        <View layout={{ gap: spacing.xs }}>
          {warning ? (
            <InlineNotice tone="error" message={warning} />
          ) : draft ? (
            <EnteringView key={remainingMessage}>
              <Text
                {...typography.bodyMd}
                color={remaining < 0 ? colors.error : colors.onSurfaceVariant}
                textAlign="center"
              >
                {remainingMessage}
              </Text>
            </EnteringView>
          ) : null}
          {draft ? (
            <>
              <Button fullWidth title="Guardar reparto" onPress={save} disabled={!canSave} />
              <Button fullWidth title="Cancelar" variant="ghost" onPress={cancel} />
            </>
          ) : detail.blocked ? (
            <Button title="Cerrar" fullWidth variant="secondary" onPress={close} />
          ) : (
            <Button fullWidth title="Corregir reparto" onPress={edit} />
          )}
        </View>
      }
    >
      <PlanAmount
        label="Total transferido"
        value={formatCOP(detail.total)}
        hint={[formatSpanishDate(detail.dateISO), origin].filter(Boolean).join(' · ')}
      />
      {draft && !stale ? (
        <EnteringView key="edit-split">
          <View layout={{ gap: spacing.md }}>
            {rows.map((row) => {
              const paid = draft.amounts.get(row.debtId) ?? 0
              const left = row.dueAmount - paid
              return (
                <MoneyInput
                  key={row.debtId}
                  label={row.name}
                  value={paid}
                  onChangeValue={(amount) => change(row.debtId, amount)}
                  error={paid > row.maximum ? `Máximo ${formatCOP(row.maximum)}` : undefined}
                  hint={
                    !paid
                      ? 'No recibirá parte de esta transferencia.'
                      : left > 0
                        ? `Quedan ${formatCOP(left)} para el ${formatSpanishDate(row.dueDateISO, 'short')}`
                        : left < 0
                          ? `Cuota cubierta · ${formatCOP(-left)} adicionales`
                          : 'Cuota cubierta'
                  }
                />
              )
            })}
            {available.length ? (
              <EnteringView key="available-debt">
                <SelectField
                  label="Agregar otra deuda"
                  value=""
                  options={[
                    { label: 'Elegir', value: '' },
                    ...available.map((row) => ({
                      label: row.name,
                      value: row.debtId,
                      detail: `Cuota de ${formatCOP(row.dueAmount)}`,
                    })),
                  ]}
                  onChange={(id) => {
                    if (id) change(id, 0)
                  }}
                />
              </EnteringView>
            ) : null}
          </View>
        </EnteringView>
      ) : (
        <EnteringView key="view-split">
          <View>
            {detail.parts.map((row) => (
              <PlanLine key={row.id} icon="debts" title={row.name} value={formatCOP(row.amount)} />
            ))}
            {detail.previous.length ? (
              <PlanLine
                icon="calendarCheck"
                title="Repartos anteriores"
                expanded={history}
                onPress={() => showHistory(!history)}
              />
            ) : null}
            {history ? (
              <EnteringView key="split-history">
                {detail.previous.map((revision) => (
                  <View key={revision.parts[0]?.id} layout={{ paddingTop: spacing.md }}>
                    <Text {...typography.titleMd} color={colors.onSurface}>
                      {formatSpanishDate(revision.dateISO)}
                    </Text>
                    {revision.parts.map((part) => (
                      <PlanLine
                        key={part.id}
                        icon="debts"
                        title={part.name}
                        value={formatCOP(part.amount)}
                      />
                    ))}
                  </View>
                ))}
              </EnteringView>
            ) : null}
          </View>
        </EnteringView>
      )}
    </SheetFormLayout>
  )
}
