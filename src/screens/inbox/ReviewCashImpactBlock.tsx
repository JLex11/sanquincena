import { Text, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { Icon } from '../../assets/icons'
import { EnteringView, InlineNotice, SelectField, ToggleSwitch } from '../../components/ui'
import { pocketDisplayLabel } from '../../domain/pockets'
import type { Pocket, PocketId } from '../../domain/types'
import { hapticSelection } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { DuplicateConfirmation } from './DuplicateConfirmation'

export interface ReviewCashImpactPocketPicker {
  pockets: readonly Pocket[]
  value: PocketId
  onChange: (pocketId: PocketId) => void
  label?: string
}

export interface ReviewCashImpactToggle {
  value: boolean
  onChange: (value: boolean) => void
  label?: string
  accessibilityLabel?: string
  subtitle?: string
  /** Shows a hairline divider above and a leading wallet icon (card layout). */
  withIcon?: boolean
}

export interface ReviewCashImpactDuplicate {
  resetKey: string
  amount: number
  effect: string
  onConfirm: () => void
  notice?: {
    message: string
    tone?: 'error' | 'neutral' | 'success'
  }
  fallback?: ReactNode
}

export interface ReviewCashImpactBlockProps {
  pocketPicker?: ReviewCashImpactPocketPicker
  toggle?: ReviewCashImpactToggle
  effectCopy?: string
  notice?: ReactNode
  balanceAfter?: ReactNode
  duplicate?: ReviewCashImpactDuplicate
}

/** Shared pocket selector, cash-impact toggle, preview and duplicate confirmation for review flows. */
export function ReviewCashImpactBlock({
  pocketPicker,
  toggle,
  effectCopy,
  notice,
  balanceAfter,
  duplicate,
}: ReviewCashImpactBlockProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ gap: spacing.sm }}>
      {pocketPicker ? (
        <SelectField<PocketId>
          label={pocketPicker.label ?? 'Bolsillo'}
          value={pocketPicker.value}
          options={pocketPicker.pockets.map((choice) => ({
            value: choice.id,
            label: pocketDisplayLabel(choice),
          }))}
          onChange={(pocketId) => {
            hapticSelection()
            pocketPicker.onChange(pocketId)
          }}
        />
      ) : null}

      {toggle ? (
        toggle.withIcon ? (
          <View layout={{ gap: spacing.sm }}>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Icon
                name="wallet"
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.onSurfaceVariant }}
              />
              <View layout={{ flex: 1, gap: spacing.xxs }}>
                <ToggleSwitch
                  value={toggle.value}
                  onValueChange={toggle.onChange}
                  label={toggle.label ?? 'Afectar saldo'}
                  accessibilityLabel={toggle.accessibilityLabel}
                />
                {toggle.subtitle !== undefined ? (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    fontWeight={typography.bodySm.fontWeight}
                    lineHeight={typography.bodySm.lineHeight}
                    numberOfLines={2}
                  >
                    {toggle.subtitle}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        ) : (
          <ToggleSwitch
            value={toggle.value}
            onValueChange={toggle.onChange}
            label={toggle.label ?? 'Afectar saldo'}
            accessibilityLabel={toggle.accessibilityLabel}
          />
        )
      ) : null}

      {effectCopy !== undefined ? (
        <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
          {effectCopy}
        </Text>
      ) : null}

      {notice}
      {balanceAfter}

      {duplicate ? (
        <EnteringView key={duplicate.resetKey} layout={{ gap: spacing.sm }}>
          {duplicate.notice ? (
            <InlineNotice
              tone={duplicate.notice.tone ?? 'error'}
              message={duplicate.notice.message}
            />
          ) : null}
          {duplicate.fallback ?? (
            <DuplicateConfirmation
              key={duplicate.resetKey}
              amount={duplicate.amount}
              effect={duplicate.effect}
              onConfirm={duplicate.onConfirm}
            />
          )}
        </EnteringView>
      ) : null}
    </View>
  )
}
