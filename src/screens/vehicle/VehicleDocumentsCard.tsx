import { useNavigation } from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import type { IconName } from '../../assets/icons'
import { daysBetweenISO, formatSpanishDate } from '../../domain/format'
import type { Vehicle, VehicleDocumentKind } from '../../domain/types'
import { VEHICLE_DOCUMENT_KINDS, VEHICLE_DOCUMENT_META } from '../../domain/vehicleDocuments'
import type { VehicleDue } from '../../domain/vehicles'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useTodayISO } from '../../state/financialSelectors'
import { useTheme } from '../../theme/tokens'
import { MotoDivider, MotoListRow, MotoSectionTitle } from './MotoListRow'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'
import { vehicleLabels } from './vehicleCopy'

export const VEHICLE_DOCUMENT_ICONS: Record<VehicleDocumentKind, IconName> = {
  soat: 'shield',
  tecno: 'wrench',
  tarjeta_propiedad: 'receipt',
  licencia: 'user',
}

function VehicleDocumentRow({
  vehicle,
  kind,
  dueDateISO,
}: {
  vehicle: Vehicle
  kind: VehicleDocumentKind
  dueDateISO?: string
}) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const saved = vehicle.documents?.[kind]
  const { status } = useVehiclePhotoImageState(saved?.fileName)
  const ready = saved !== undefined && status === 'ready'
  const missing = saved === undefined || status === 'missing'
  const todayISO = useTodayISO()
  const overdue = dueDateISO !== undefined && dueDateISO < todayISO
  const dueSoon = dueDateISO !== undefined && !overdue && daysBetweenISO(todayISO, dueDateISO) <= 30
  const dueLabel = dueDateISO
    ? `${overdue ? 'Venció' : 'Vence'} el ${formatSpanishDate(dueDateISO)}`
    : undefined
  let detail: string
  if (saved === undefined) detail = dueLabel ? `${dueLabel} · Añadir documento` : 'Añadir documento'
  else if (status === 'missing')
    detail = dueLabel
      ? `${dueLabel} · Archivo no disponible aquí`
      : 'Archivo no disponible aquí · Añadir de nuevo'
  else if (dueLabel) detail = dueLabel
  else detail = saved.addedAtISO ? `Guardado el ${formatSpanishDate(saved.addedAtISO)}` : 'Guardado'
  const detailTone: 'neutral' | 'warning' | 'error' =
    dueDateISO !== undefined ? (overdue ? 'error' : dueSoon ? 'warning' : 'neutral') : 'neutral'
  return (
    <>
      <MotoListRow
        icon={VEHICLE_DOCUMENT_ICONS[kind]}
        title={kind === 'tecno' ? 'Técnico-mecánica' : VEHICLE_DOCUMENT_META[kind].label}
        detail={detail}
        detailTone={detailTone}
        action={ready ? 'Ver' : undefined}
        indicator={missing ? 'plus' : 'arrow'}
        onPress={
          ready
            ? () => navigation.navigate('VehicleDocumentViewerSheet', { kind })
            : missing
              ? () => navigation.navigate('VehicleDocumentCaptureSheet', { kind })
              : undefined
        }
      />
      <MotoDivider />
    </>
  )
}

export function VehicleDocumentsCard({
  vehicle,
  documentDues,
}: {
  vehicle: Vehicle
  documentDues: readonly VehicleDue[]
}) {
  const navigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const { colors, spacing, typography } = useTheme()
  const saved = VEHICLE_DOCUMENT_KINDS.filter(
    (kind) => vehicle.documents?.[kind] !== undefined,
  ).length
  const fields: [string, string | undefined][] = [
    ['Placa', vehicle.plate],
    ['Marca', vehicle.brand],
    ['Modelo', vehicle.model],
    ['Año', vehicle.year?.toString()],
    ['Cilindraje', vehicle.engineCc !== undefined ? `${vehicle.engineCc} cc` : undefined],
    ['Color', vehicle.color],
    [
      'Kilometraje',
      vehicle.currentKm !== undefined
        ? `${Math.round(vehicle.currentKm).toLocaleString('es-CO')} km`
        : undefined,
    ],
    [
      'Fecha de compra',
      vehicle.purchaseDateISO ? formatSpanishDate(vehicle.purchaseDateISO) : undefined,
    ],
  ]
  return (
    <View layout={{ gap: spacing.md }}>
      <MotoSectionTitle
        title="Documentos"
        label={`${saved} de ${VEHICLE_DOCUMENT_KINDS.length} guardados`}
      />
      {VEHICLE_DOCUMENT_KINDS.map((kind) => (
        <VehicleDocumentRow
          key={kind}
          vehicle={vehicle}
          kind={kind}
          dueDateISO={
            kind === 'licencia'
              ? vehicle.licenseExpiryISO
              : documentDues.find((due) => due.expenseKind === kind)?.dueDateISO
          }
        />
      ))}
      <MotoSectionTitle
        title={vehicleLabels(vehicle.kind).dataTitle}
        label="Editar ficha"
        onPress={() => navigation.navigate('MotoFormSheet')}
      />
      {fields.every(([, value]) => !value) ? (
        <Text {...typography.bodyMd} color={colors.onSurfaceVariant}>
          {`Edita la ficha para completar los datos de ${vehicleLabels(vehicle.kind).yourPossessive}.`}
        </Text>
      ) : null}
      {fields.map(([label, value]) =>
        value ? (
          <View
            key={label}
            layout={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', minHeight: 30 }}
          >
            <Text {...typography.bodyMd} color={colors.onSurfaceVariant} layout={{ flex: 1 }}>
              {label}
            </Text>
            <Text {...typography.labelLg} color={colors.onSurface} layout={{ maxWidth: '65%' }}>
              {value}
            </Text>
          </View>
        ) : null,
      )}
    </View>
  )
}
