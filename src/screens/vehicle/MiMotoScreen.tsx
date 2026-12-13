import { useNavigation } from 'nitro-ui-navigation'
import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  EmptyStateCard,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  SheetBackButton,
  useScrollingHeader,
} from '../../components/ui'
import { vehicleStoredFileNames } from '../../domain/vehicleDocuments'
import { hapticNotification } from '../../native/haptics'
import type { PlanStackParamList, StackNavigationProp } from '../../navigation/types'
import { useFinancialActions, useVehicleSummary } from '../../state/financialSelectors'
import { deletePocketQrFile } from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { MotoAporte } from './MotoAporte'
import { MotoGastos } from './MotoGastos'
import { MotoSavingsCards } from './MotoSavingsCards'
import { useVehiclePhotoImageState } from './useVehiclePhotoImage'
import { VehicleDocumentsCard } from './VehicleDocumentsCard'

const sections = [
  { value: 'ahorro', label: 'Ahorro' },
  { value: 'gastos', label: 'Gastos' },
  { value: 'documentos', label: 'Documentos' },
] as const
type Section = (typeof sections)[number]['value']

export function MiMotoScreen() {
  const planNavigation = useNavigation<StackNavigationProp<PlanStackParamList, 'MiMotoHome'>>()
  const summary = useVehicleSummary()
  const { archiveVehicle } = useFinancialActions()
  const [section, setSection] = useState<Section>('ahorro')
  const [confirmArchive, setConfirmArchive] = useState(false)
  const insets = useSafeAreaInsets()
  const header = useScrollingHeader()
  const backButton = <SheetBackButton label="Volver" onPress={() => planNavigation.goBack()} />
  const { colors, spacing, radii, typography } = useTheme()
  const photoState = useVehiclePhotoImageState(summary?.vehicle.photoFileName)
  useEffect(() => {
    if (!confirmArchive) return
    const timer = setTimeout(() => setConfirmArchive(false), 4000)
    return () => clearTimeout(timer)
  }, [confirmArchive])
  const contentPadding = {
    paddingTop: getFloatingHeaderContentOffset(insets.top),
    paddingHorizontal: spacing.pageMargin,
    paddingBottom: getFloatingBottomContentOffset(insets.bottom),
  }
  if (summary === null) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
          <ScrollViewContent layout={contentPadding}>
            <EmptyStateCard
              title="Registra tu moto"
              description="Registra tu moto y lleva en un solo lugar el SOAT, la revisión técnico-mecánica, el impuesto vehicular y la gasolina."
              icon={
                <Icon
                  name="moto"
                  resizeMode="contain"
                  layout={{ width: 24, height: 24 }}
                  style={{ tintColor: colors.onPrimaryContainer }}
                />
              }
              primaryAction={{
                label: 'Registrar mi moto',
                onPress: () => planNavigation.navigate('MotoFormSheet'),
              }}
            />
          </ScrollViewContent>
        </ScrollView>
        <FloatingHeader title="Mi moto" showSidebarButton={false} leftContent={backButton} />
      </View>
    )
  }
  const { vehicle, savingsPlan: plan } = summary
  const backdropColor = plan.immediate > 0 ? colors.warningContainer : colors.primaryContainer
  const paddingHorizontal = spacing.lg + spacing.xs
  const caption = [vehicle.plate, vehicle.year].filter(Boolean).join('  ·  ')
  const radius = radii.xl + spacing.xs
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.surface }}>
      <ScrollView
        onScroll={header.onScroll}
        contentInsetAdjustmentBehavior="never"
        layout={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
      >
        <ScrollViewContent layout={{ paddingBottom: contentPadding.paddingBottom }}>
          <View
            layout={{ paddingTop: contentPadding.paddingTop, paddingHorizontal }}
            style={{ background: backdropColor }}
          >
            <FloatingPill
              surface={false}
              layout={{ height: 68 }}
              accessibilityLabel={`Editar ficha de ${vehicle.alias}, ${caption}`}
              onPress={() => planNavigation.navigate('MotoFormSheet')}
            >
              <View
                layout={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}
              >
                {photoState.status === 'ready' ? (
                  <View
                    layout={{ width: 44, height: 44, overflow: 'hidden' }}
                    style={{ cornerRadius: radii.full }}
                  >
                    <Image
                      image={photoState.image}
                      resizeMode="cover"
                      layout={{ width: '100%', height: '100%' }}
                    />
                  </View>
                ) : (
                  <Icon
                    name="moto"
                    resizeMode="contain"
                    layout={{ width: 36, height: 36 }}
                    style={{ tintColor: colors.primary }}
                  />
                )}
                <View layout={{ flex: 1, gap: spacing.xxs }}>
                  <Text {...typography.headlineMd} numberOfLines={1} color={colors.onSurface}>
                    {vehicle.alias}
                  </Text>
                  {caption ? (
                    <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                      {caption}
                    </Text>
                  ) : null}
                </View>
                <Icon
                  name="edit"
                  resizeMode="contain"
                  layout={{ width: 20, height: 20 }}
                  style={{ tintColor: colors.onSurfaceVariant }}
                />
              </View>
            </FloatingPill>
            <View layout={{ height: 1 }} style={{ background: colors.outlineVariant }} />
            <MotoAporte
              plan={plan}
              compact={section !== 'ahorro'}
              onExpand={() => setSection('ahorro')}
            />
          </View>
          <View style={{ background: backdropColor }}>
            <View
              isUserInteractionEnabled={false}
              layout={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: radius }}
              style={{ background: colors.surface }}
            />
            <View
              layout={{
                paddingHorizontal,
                paddingTop: paddingHorizontal,
                paddingBottom: spacing.lg,
              }}
              style={{ background: colors.surface, cornerRadius: radius }}
            >
              <SegmentedControl<Section>
                fullWidth
                options={sections}
                value={section}
                onChange={(next) => {
                  setConfirmArchive(false)
                  setSection(next)
                }}
                variant="tonal"
              />
            </View>
          </View>
          <View layout={{ paddingHorizontal }}>
            {section === 'ahorro' ? (
              <>
                {plan.items.length ? <AssistantLink query="vehicle" /> : null}
                <MotoSavingsCards plan={plan} rules={summary.rules} />
              </>
            ) : section === 'gastos' ? (
              <MotoGastos summary={summary} />
            ) : (
              <View layout={{ gap: spacing.lg }}>
                <VehicleDocumentsCard vehicle={vehicle} documentDues={summary.documentDues} />
                {confirmArchive ? (
                  <Text
                    color={colors.onSurfaceVariant}
                    fontSize={typography.bodySm.fontSize}
                    lineHeight={typography.bodySm.lineHeight}
                  >
                    Se archivará la ficha y se pausarán sus gastos futuros. El historial de pagos se
                    conserva.
                  </Text>
                ) : null}
                <Button
                  title={confirmArchive ? 'Toca otra vez para archivar' : 'Archivar moto'}
                  variant="destructiveGhost"
                  onPress={() => {
                    if (!confirmArchive) {
                      hapticNotification('warning')
                      setConfirmArchive(true)
                      return
                    }
                    hapticNotification('success')
                    archiveVehicle(vehicle.id)
                    for (const fileName of vehicleStoredFileNames(vehicle)) {
                      void deletePocketQrFile(fileName)
                    }
                    setConfirmArchive(false)
                  }}
                />
              </View>
            )}
          </View>
        </ScrollViewContent>
      </ScrollView>
      <FloatingHeader
        title="Mi moto"
        scroll={header}
        showSidebarButton={false}
        leftContent={backButton}
      />
    </View>
  )
}
