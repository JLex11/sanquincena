import { Image, Text, View } from 'nitro-ui-renderer'
import type { ImageLoader } from 'nitro-ui-renderer/hybrids'
import type { ReactElement, ReactNode } from 'react'
import azulNocheBackdrop from '../../assets/debt-cards/azul_noche.webp'
import grafitoBackdrop from '../../assets/debt-cards/grafito.webp'
import pinoBackdrop from '../../assets/debt-cards/pino.webp'
import tealBackdrop from '../../assets/debt-cards/teal.webp'
import terracotaBackdrop from '../../assets/debt-cards/terracota.webp'
import violetaBackdrop from '../../assets/debt-cards/violeta.webp'
import { Icon } from '../../assets/icons'
import type { DebtCardPreset } from '../../domain/debtCardPresets'
import { formatCOP } from '../../domain/format'
import type { DebtColorPreset, DebtKind } from '../../domain/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'

export type DebtCardStatus = 'activa' | 'saldada' | 'no_amortiza'

export const DEBT_CARD_HEIGHT = 204
export const DEBT_CARD_COMPACT_HEIGHT = 176

/**
 * Pre-rendered backdrop per preset (diagonal gradient + contour lines
 * baked at 4x by scripts/generate-debt-card-assets.ts). A decoded bitmap
 * survives stack reordering instantly, unlike a TGFX texture that must be
 * recreated when its view is re-parented mid-swipe.
 */
export const DEBT_CARD_BACKDROP_IMAGES: Record<DebtColorPreset, ImageLoader> = {
  violeta: violetaBackdrop,
  azul_noche: azulNocheBackdrop,
  pino: pinoBackdrop,
  terracota: terracotaBackdrop,
  grafito: grafitoBackdrop,
  teal: tealBackdrop,
}

export const DEBT_CARD_STATUS_LABELS: Record<DebtCardStatus, string> = {
  activa: 'Activa',
  saldada: 'Saldada',
  no_amortiza: 'Cuota baja',
}

/** Appends a hex alpha suffix to a #RRGGBB color; other formats pass through. */
function withAlpha(color: string, alphaHex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}${alphaHex}` : color
}

export interface DebtCardProps {
  name: string
  kind: DebtKind
  balance: number
  cutoffDay: number
  paymentDay: number
  status: DebtCardStatus
  preset: DebtCardPreset
  compact?: boolean
  /**
   * Full-bleed hero variant (debt detail): no fixed height, no radius, no
   * horizontal inset of its own — the parent paints the backdrop and the
   * status/header rows above the content.
   */
  bleed?: boolean
  /** When false, the internal gradient backdrop is skipped (parent paints it). */
  showBackground?: boolean
  /**
   * 'neighbor' renders the compact peek layout: the balance moves into the
   * header row (with a directional chevron) and the middle balance block
   * disappears, so the strip that peeks from behind the front card reads
   * like the header of a stacked card instead of a cropped slice.
   */
  variant?: 'full' | 'neighbor'
  /** Chevron direction of the neighbor strip (outward from its slot). */
  neighborDirection?: 'up' | 'down'
  /** Wraps only the balance block, e.g. with the shared element of the settled card. */
  renderBalance?: (balanceBlock: ReactElement) => ReactNode
}

/**
 * Wallet-style debt card: fixed height, gradient + contour backdrop clipped
 * to the card radius, and all foreground copy in the preset on-color. The
 * space-between column pins the header, balance and footer to the top,
 * middle and bottom of the fixed height.
 */
export function DebtCard({
  name,
  kind,
  balance,
  cutoffDay,
  paymentDay,
  status,
  preset,
  compact = false,
  bleed = false,
  showBackground = true,
  variant = 'full',
  neighborDirection = 'up',
  renderBalance,
}: DebtCardProps) {
  const { colors, fonts, radii, spacing, typography } = useTheme()
  const onColor = preset.onColor
  const onColor70 = withAlpha(onColor, 'B3')
  const onColor35 = withAlpha(onColor, '59')
  const onColor25 = withAlpha(onColor, '40')
  const chipSize = compact ? 32 : 40
  const chipIconSize = compact ? 16 : 20
  const amountTypography = compact ? typography.titleLg : typography.displayLgMobile

  return (
    <View
      isUserInteractionEnabled={!bleed}
      layout={{
        height: bleed ? undefined : compact ? DEBT_CARD_COMPACT_HEIGHT : DEBT_CARD_HEIGHT,
        overflow: 'hidden',
        paddingHorizontal: bleed ? spacing.pageMargin : compact ? spacing.md : spacing.lg,
        paddingVertical: bleed ? spacing.lg : compact ? spacing.md : spacing.lg,
        justifyContent: 'space-between',
        gap: bleed ? spacing.lg : undefined,
      }}
      // Solid preset base behind the backdrop image: covers the brief
      // first-decode window on mount (and any reparenting during swipes).
      style={{
        cornerRadius: bleed ? 0 : radii.xl,
        ...(showBackground ? { background: preset.base } : {}),
      }}
    >
      {showBackground ? (
        <Image
          image={DEBT_CARD_BACKDROP_IMAGES[preset.id]}
          resizeMode="stretch"
          isUserInteractionEnabled={false}
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
      ) : null}

      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <View
          layout={{
            width: chipSize,
            height: chipSize,
            flexShrink: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ background: '#FFFFFF26', cornerRadius: radii.md }}
        >
          <Icon
            name={kind === 'credit_card' ? 'debts' : 'loan'}
            resizeMode="contain"
            layout={{ width: chipIconSize, height: chipIconSize }}
            style={{ tintColor: onColor }}
          />
        </View>
        <View layout={{ flex: 1, gap: spacing.xxs }}>
          <Text
            color={onColor}
            fontSize={typography.titleLg.fontSize}
            lineHeight={typography.titleLg.lineHeight}
            fontWeight={typography.titleLg.fontWeight}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {name}
          </Text>
          <Text
            color={onColor70}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
            numberOfLines={1}
          >
            {kind === 'credit_card' ? 'Tarjeta de crédito' : 'Préstamo'}
          </Text>
        </View>
        {variant === 'neighbor' ? (
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              flexShrink: 0,
              gap: spacing.xs,
            }}
          >
            <Text
              color={onColor}
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              numberOfLines={1}
            >
              {formatCOP(balance)}
            </Text>
            <Icon
              name="arrowUp"
              resizeMode="contain"
              layout={{ width: 16, height: 16 }}
              style={{
                tintColor: onColor70,
                rotate: neighborDirection === 'down' ? 180 : 0,
              }}
            />
          </View>
        ) : (
          <View
            layout={{
              flexDirection: 'row',
              alignItems: 'center',
              flexShrink: 0,
              gap: spacing.xs,
              paddingHorizontal: spacing.sm,
              paddingVertical: spacing.xxs,
              ...hairlineBorderLayout(1),
            }}
            style={{
              cornerRadius: radii.full,
              ...hairlineBorderStyle(colors, onColor35),
            }}
          >
            <View
              layout={{ width: 6, height: 6 }}
              style={{
                background: status === 'no_amortiza' ? colors.warning : onColor,
                cornerRadius: radii.full,
              }}
            />
            <Text
              color={onColor}
              fontSize={typography.labelSm.fontSize}
              lineHeight={typography.labelSm.lineHeight}
              fontWeight="semibold"
              numberOfLines={1}
            >
              {DEBT_CARD_STATUS_LABELS[status]}
            </Text>
          </View>
        )}
      </View>

      {variant === 'full'
        ? (() => {
            const balanceBlock = (
              <View layout={{ gap: spacing.xxs }}>
                <Text
                  color={onColor70}
                  fontSize={typography.labelSm.fontSize}
                  lineHeight={typography.labelSm.lineHeight}
                  fontWeight={typography.labelSm.fontWeight}
                >
                  Saldo actual
                </Text>
                <Text
                  color={onColor}
                  font={fonts.tabularBold}
                  fontSize={amountTypography.fontSize}
                  lineHeight={amountTypography.lineHeight}
                  numberOfLines={1}
                >
                  {formatCOP(balance)}
                </Text>
              </View>
            )
            return renderBalance ? renderBalance(balanceBlock) : balanceBlock
          })()
        : null}

      <View layout={{ gap: spacing.sm }}>
        <View layout={{ height: 1, width: '100%' }} style={{ background: onColor25 }} />
        <View
          layout={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.xs,
            justifyContent: variant === 'neighbor' ? 'space-between' : undefined,
          }}
        >
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Icon
              name="calendar"
              resizeMode="contain"
              layout={{ width: 14, height: 14 }}
              style={{ tintColor: onColor70 }}
            />
            <Text
              color={onColor70}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
            >
              {kind === 'credit_card' ? `Corte el día ${cutoffDay}` : `Pago el día ${paymentDay}`}
            </Text>
          </View>
          {variant === 'neighbor' ? (
            <Text
              color={onColor}
              font={fonts.tabularBold}
              fontSize={typography.titleMd.fontSize}
              lineHeight={typography.titleMd.lineHeight}
              numberOfLines={1}
            >
              {formatCOP(balance)}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  )
}
