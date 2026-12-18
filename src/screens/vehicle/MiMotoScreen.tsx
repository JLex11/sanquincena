import { useNavigation } from 'nitro-ui-navigation'
import {
  Image,
  ScrollView,
  ScrollViewContent,
  Text,
  useSafeAreaInsets,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { AssistantLink } from '../../components/AssistantLink'
import {
  Button,
  EmptyStateCard,
  FloatingBackButton,
  FloatingHeader,
  FloatingPill,
  getFloatingBottomContentOffset,
  getFloatingHeaderContentOffset,
  SegmentedControl,
  useScrollingHeader,
} from '../../components/ui'
import { AdaptiveScrollColumns, useAdaptiveLayout } from '../../components/ui/Adaptive'
import { ConnectedSurface } from '../../components/ui/TabSurface'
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
  const [expensesExpanded, setExpensesExpanded] = useState(false)
  const insets = useSafeAreaInsets()
  const layout = useAdaptiveLayout()
  const header = useScrollingHeader()
  const contentRef = useRef<ViewRef | null>(null)
  const backButton = <FloatingBackButton label="Volver" onPress={() => planNavigation.goBack()} />
  const { colors, spacing, radii, typography } = useTheme()
  const photoState = useVehiclePhotoImageState(summary?.vehicle.photoFileName)
  const contentPadding = {
    paddingTop: getFloatingHeaderContentOffset(insets.top, false, layout.headerMode === 'compact'),
    paddingHorizontal: spacing.pageMargin,
    paddingBottom: getFloatingBottomContentOffset(insets.bottom, layout.adaptive),
  }
  if (summary === null) {
    return (
      <View layout={{ flex: 1 }} style={{ background: colors.background }}>
        <View ref={contentRef} layout={{ flex: 1 }}>
          <ScrollView
            layout={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentInsetAdjustmentBehavior={layout.adaptive ? 'never' : undefined}
          >
            <ScrollViewContent layout={contentPadding}>
              <EmptyStateCard
                layout={
                  layout.adaptive
                    ? { alignSelf: 'center', width: '100%', maxWidth: 560 }
                    : undefined
                }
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
        </View>
        <FloatingHeader
          title="Mi moto"
          blurSourceRef={contentRef}
          showSidebarButton={false}
          leftContent={backButton}
        />
      </View>
    )
  }
  const { vehicle, savingsPlan: plan } = summary
  const backdropColor = plan.immediate > 0 ? colors.warningContainer : colors.primaryContainer
  const paddingHorizontal = spacing.lg + spacing.xs
  const caption = [vehicle.plate, vehicle.year].filter(Boolean).join('  ·  ')
  const split = layout.supportsColumns
  const assistant =
    section === 'ahorro' && plan.items.length ? <AssistantLink query="vehicle" /> : null
  return (
    <View layout={{ flex: 1 }} style={{ background: colors.canvas }}>
      <AdaptiveScrollColumns
        contentRef={contentRef}
        split={split}
        top={contentPadding.paddingTop}
        bottom={contentPadding.paddingBottom}
        onScroll={header.onScroll}
        first={
          <>
            <View
              layout={{ paddingTop: split ? 0 : contentPadding.paddingTop, paddingHorizontal }}
              style={{ background: backdropColor, ...(split ? { cornerRadius: spacing.lg } : {}) }}
            >
              <FloatingPill
                surface={false}
                layout={{ height: 68 }}
                accessibilityLabel={`Editar ficha de ${vehicle.alias}, ${caption}`}
                onPress={() => planNavigation.navigate('MotoFormSheet')}
              >
                <View
                  layout={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.md,
                  }}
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
                compact={!split && section !== 'ahorro'}
                onExpand={() => setSection('ahorro')}
              />
            </View>
            {split ? assistant : null}
          </>
        }
        second={
          <>
            <ConnectedSurface detached={split} backdropColor={backdropColor}>
              <View layout={{ paddingBottom: spacing.lg }}>
                <SegmentedControl<Section>
                  fullWidth
                  options={sections}
                  value={section}
                  onChange={(next) => {
                    setConfirmArchive(false)
                    if (next !== 'gastos') setExpensesExpanded(false)
                    setSection(next)
                  }}
                  variant="tonal"
                />
              </View>
            </ConnectedSurface>
            <View layout={{ paddingHorizontal: split ? 0 : paddingHorizontal }}>
              {section === 'ahorro' ? (
                <>
                  {split ? null : assistant}
                  <MotoSavingsCards plan={plan} rules={summary.rules} />
                </>
              ) : section === 'gastos' ? (
                <MotoGastos
                  summary={summary}
                  expanded={expensesExpanded}
                  onToggle={() => setExpensesExpanded((value) => !value)}
                />
              ) : (
                <View layout={{ gap: spacing.lg }}>
                  <VehicleDocumentsCard vehicle={vehicle} documentDues={summary.documentDues} />
                  {confirmArchive ? (
                    <View layout={{ gap: spacing.sm }}>
                      <Text {...typography.titleMd} color={colors.error}>
                        ¿Archivar esta moto?
                      </Text>
                      <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
                        Se archivará la ficha y se pausarán sus gastos futuros. El historial de
                        pagos se conserva.
                      </Text>
                      <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
                        <Button
                          title="Cancelar"
                          variant="secondary"
                          layout={{ flex: 1 }}
                          onPress={() => setConfirmArchive(false)}
                        />
                        <Button
                          title="Confirmar"
                          variant="destructive"
                          layout={{ flex: 1 }}
                          onPress={() => {
                            hapticNotification('success')
                            archiveVehicle(vehicle.id)
                            for (const fileName of vehicleStoredFileNames(vehicle)) {
                              void deletePocketQrFile(fileName)
                            }
                            setConfirmArchive(false)
                          }}
                        />
                      </View>
                    </View>
                  ) : (
                    <Button
                      title="Archivar moto"
                      variant="destructiveGhost"
                      onPress={() => {
                        hapticNotification('warning')
                        setConfirmArchive(true)
                      }}
                    />
                  )}
                </View>
              )}
            </View>
          </>
        }
      />
      <FloatingHeader
        title="Mi moto"
        scroll={header}
        blurSourceRef={contentRef}
        showSidebarButton={false}
        leftContent={backButton}
      />
    </View>
  )
}
