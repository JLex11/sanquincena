import { View, type ViewRef } from 'nitro-ui-renderer'
import type { ReactNode, RefObject } from 'react'
import { Icon, type IconName } from '../../assets/icons'
import { useTheme } from '../../theme/tokens'

export function ConnectedSurface({
  backdropColor,
  children,
  detached = false,
  surfaceRef,
}: {
  backdropColor: string
  children: ReactNode
  detached?: boolean
  surfaceRef?: RefObject<ViewRef | null>
}) {
  const { colors, radii, spacing } = useTheme()
  if (detached) return children
  const radius = radii.xl + spacing.xs
  const inset = spacing.lg + spacing.xs
  return (
    <View style={{ background: backdropColor }}>
      <View
        isUserInteractionEnabled={false}
        layout={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: radius }}
        style={{ background: colors.canvas }}
      />
      <View
        ref={surfaceRef}
        layout={{ paddingHorizontal: inset, paddingTop: inset }}
        style={{ background: colors.canvas, cornerRadius: radius }}
      >
        {children}
      </View>
    </View>
  )
}

export function IconTile({
  icon,
  warning = false,
  filled = false,
}: {
  icon: IconName
  warning?: boolean
  filled?: boolean
}) {
  const { colors, radii, spacing } = useTheme()
  return (
    <View
      layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
      style={{
        background: warning ? colors.warningContainer : colors.primaryContainer,
        cornerRadius: radii.md + spacing.xs,
      }}
    >
      <Icon
        name={icon}
        filled={filled}
        resizeMode="contain"
        layout={{ width: 20, height: 20 }}
        style={{ tintColor: warning ? colors.onWarningContainer : colors.primary }}
      />
    </View>
  )
}

export function movementIcon(
  title: string,
  category: string | undefined,
  direction: 'in' | 'out',
): IconName {
  const label = `${category ?? ''} ${title}`.toLowerCase()
  if (/\b(moto|soat|motocicleta)\b/.test(label)) return 'moto'
  if (/internet|wi-?fi/.test(label)) return 'wifi'
  if (/arriendo|alquiler|vivienda|hipoteca/.test(label)) return 'house'
  if (/netflix|streaming|televisi[oó]n/.test(label)) return 'tv'
  if (/mercado|compras|supermercado/.test(label)) return 'shoppingBag'
  if (/gasolina|combustible/.test(label)) return 'fuel'
  if (/tarjeta|deuda|cr[eé]dito/.test(label)) return 'debts'
  if (/ahorro|meta\b/.test(label)) return 'piggyBank'
  if (/transporte|taxi|veh[ií]culo/.test(label)) return 'car'
  return direction === 'in' ? 'briefcase' : 'receipt'
}
