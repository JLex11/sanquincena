import type { IconName } from '../../assets/icons'
import type { VehicleExpenseKind } from '../../domain/types'

export const VEHICLE_KIND_ICONS: Record<VehicleExpenseKind, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  impuesto: 'receipt',
  gasolina: 'fuel',
  mantenimiento: 'wrench',
  seguro: 'shield',
  parqueadero: 'receipt',
  otro: 'calendar',
}
