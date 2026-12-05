import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { Button, Card, ToggleSwitch } from '../../../components/ui'
import { formatCOP, formatSpanishDate } from '../../../domain/format'
import type { EngineResult, TransactionObservation } from '../../../domain/inbox/types'
import { useFinancialStore } from '../../../state/FinancialStore'
import { type InboxReceipt, useInboxActions } from '../../../state/inboxActions'
import { useTheme } from '../../../theme/tokens'
import { accountLabel, cashEffectCopy, reviewCopy, typeLabel } from '../../inbox/bankCopy'

export interface BankMessageCardProps {
  result: EngineResult
  input: string
  onOpenSheet: () => void
}

function issuerLabel(observation: TransactionObservation): string {
  if (observation.issuerId === 'bancolombia') return 'Bancolombia'
  if (observation.issuerId === 'nequi') return 'Nequi'
  if (observation.issuerId === 'nu') return 'Nu'
  return 'Banco'
}

/**
 * Assistant-side preview for a pasted bank message. It uses the same engine
 * draft and the same confirmation hook as AnalizarMensajeSheet, but stays in
 * the conversation so the user does not have to leave the chat.
 */
export function BankMessageCard({ result, input, onOpenSheet }: BankMessageCardProps) {
  const { state } = useFinancialStore()
  const { confirm, undo } = useInboxActions()
  const { colors, spacing, typography, fonts } = useTheme()

  const observation =
    result.status === 'accepted'
      ? result.observation
      : result.status === 'review'
        ? result.observation
        : undefined
  const draft =
    result.status === 'accepted'
      ? result.draft
      : result.status === 'review'
        ? result.draft
        : undefined

  const [affectsCashOverride, setAffectsCashOverride] = useState<boolean | null>(null)
  const [receipt, setReceipt] = useState<InboxReceipt | null>(null)
  const [error, setError] = useState('')

  // The pasted text is the identity of the preview: a new message resets the
  // local toggle, receipt and error even though the effect body only uses setters.
  // biome-ignore lint/correctness/useExhaustiveDependencies: input is the reset trigger
  useEffect(() => {
    setAffectsCashOverride(null)
    setReceipt(null)
    setError('')
  }, [input])

  if (observation === undefined) return null

  const defaultAffectsCash = observation.occurredAtISO >= state.anchorDateISO
  const affectsCash = affectsCashOverride ?? defaultAffectsCash
  const canConfirm = draft !== undefined && observation.type !== 'card_payment'
  const meta = [
    formatSpanishDate(observation.occurredAtISO, 'medium'),
    draft?.category !== undefined && draft.category !== '' ? draft.category : undefined,
    accountLabel(observation),
    observation.counterpartyAccount !== undefined
      ? `a cuenta *${observation.counterpartyAccount}`
      : undefined,
  ]
    .filter((part): part is string => part !== undefined)
    .join(' · ')

  const register = () => {
    if (draft === undefined) return
    const outcome = confirm(draft, { affectsCash })
    if (!outcome.ok) {
      setError(outcome.error ?? 'No se pudo registrar el movimiento.')
      return
    }
    setReceipt(outcome.receipt ?? null)
    setError('')
  }

  const handleUndo = () => {
    if (receipt === null) return
    undo(receipt)
    setReceipt(null)
    setError('')
  }

  return (
    <Card variant="low" padding={spacing.md} layout={{ gap: spacing.sm }}>
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.labelMd.fontSize}
        lineHeight={typography.labelMd.lineHeight}
        fontWeight={typography.labelMd.fontWeight}
        numberOfLines={1}
      >
        {`Mensaje de ${issuerLabel(observation)} · ${typeLabel(observation.type)}`}
      </Text>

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
          numberOfLines={2}
          layout={{ flexShrink: 1 }}
        >
          {draft?.title ?? typeLabel(observation.type)}
        </Text>
        <Text
          color={colors.onSurface}
          font={fonts.tabularBold}
          fontSize={typography.headlineMd.fontSize}
          lineHeight={typography.headlineMd.lineHeight}
          numberOfLines={1}
        >
          {formatCOP(observation.amount)}
        </Text>
      </View>

      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        numberOfLines={2}
      >
        {meta}
      </Text>

      {result.status === 'review' ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {reviewCopy(result.reason)}
        </Text>
      ) : null}

      {error !== '' ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
        >
          {error}
        </Text>
      ) : null}

      {canConfirm && receipt === null ? (
        <View layout={{ gap: spacing.sm }}>
          <ToggleSwitch
            value={affectsCash}
            onValueChange={setAffectsCashOverride}
            label="Afectar saldo"
          />
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {cashEffectCopy(observation?.direction, affectsCash)}
          </Text>
          <Button
            title={affectsCash ? 'Registrar y pagar' : 'Registrar solo historial'}
            variant="primary"
            size="sm"
            fullWidth
            onPress={register}
          />
        </View>
      ) : null}

      {receipt !== null ? (
        <View layout={{ gap: spacing.sm }}>
          <Text
            color={colors.onSurface}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
          >
            {receipt.summary}
          </Text>
          <Button title="Deshacer" variant="secondary" size="sm" fullWidth onPress={handleUndo} />
        </View>
      ) : null}

      <Button
        title="Editar en hoja"
        variant="ghost"
        size="sm"
        accessibilityLabel="Editar mensaje en hoja"
        onPress={onOpenSheet}
        layout={{ alignSelf: 'flex-start' }}
      />
    </Card>
  )
}
