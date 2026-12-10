import { Text, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import {
  Button,
  Card,
  SegmentedControl,
  type SegmentedOption,
  SettingsRow,
} from '../../components/ui'
import { describePaymentDays } from '../../domain/frequency'
import type { ExperienceMode, ThemeMode } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import { paydayChoiceForDays } from './perfilTabs'

const THEME_OPTIONS: ReadonlyArray<SegmentedOption<ThemeMode>> = [
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Oscuro', icon: 'moon' },
  { value: 'auto', label: 'Sistema', icon: 'system' },
]

const HORIZON_OPTIONS: ReadonlyArray<SegmentedOption<'90' | '365'>> = [
  { value: '90', label: '90 días' },
  { value: '365', label: '12 meses' },
]

export interface PreferenciasTabProps {
  themeMode: ThemeMode
  onThemeChange: (next: ThemeMode) => void
  horizonDays: number
  onHorizonChange: (next: 90 | 365) => void
  experience: ExperienceMode
  onExperienceChange: (next: ExperienceMode) => void
  remindersEnabled: boolean
  onRemindersToggle: (next: boolean) => void
  reminderPermissionMissing: boolean
  onRequestReminderPermission: () => void
  onOpenRecordatorios: () => void
  payCycleDays: readonly number[]
  onOpenDiasPago: () => void
  showOverlay: boolean
  overlayEnabled: boolean
  overlaySubtitle: string | undefined
  overlayPermission: boolean
  onOverlayToggle: (next: boolean) => void
  onOverlayGrantPermission: () => void
}

function GroupDivider() {
  const { colors, spacing } = useTheme()
  return (
    <View
      layout={{ height: 1, marginHorizontal: spacing.lg }}
      style={{ background: colors.outlineVariant }}
    />
  )
}

function SegmentedGroup({ title, children }: { title: string; children: ReactNode }) {
  const { colors, spacing, typography } = useTheme()
  return (
    <View layout={{ padding: spacing.lg, gap: spacing.sm }}>
      <Text
        color={colors.onSurface}
        fontSize={typography.titleMd.fontSize}
        lineHeight={typography.titleMd.lineHeight}
        fontWeight={typography.titleMd.fontWeight}
        numberOfLines={1}
      >
        {title}
      </Text>
      {children}
    </View>
  )
}

function paydayValue(days: readonly number[]): string {
  const choice = paydayChoiceForDays(days)
  if (choice === '15/30') return '15 y 30'
  if (choice === '30') return 'Día 30'
  if (choice === '15') return 'Día 15'
  return describePaymentDays(days)
}

export function PreferenciasTab(props: PreferenciasTabProps) {
  const { colors, spacing, typography } = useTheme()

  return (
    <View layout={{ gap: spacing.lg }}>
      <Card variant="surface" padding={0}>
        <SegmentedGroup title="Tema">
          <SegmentedControl<ThemeMode>
            options={THEME_OPTIONS}
            value={props.themeMode}
            onChange={props.onThemeChange}
            fullWidth
          />
        </SegmentedGroup>
        <GroupDivider />
        <SegmentedGroup title="Horizonte">
          <SegmentedControl<'90' | '365'>
            options={HORIZON_OPTIONS}
            value={props.horizonDays === 90 ? '90' : '365'}
            onChange={(val) => props.onHorizonChange(val === '90' ? 90 : 365)}
            fullWidth
          />
        </SegmentedGroup>
        <GroupDivider />
        <SettingsRow
          title="Modo avanzado"
          icon="sparkle"
          subtitle={
            props.experience === 'advanced'
              ? 'Muestra escenarios, tasas y opciones legales'
              : 'Oculta escenarios, tasas y opciones legales'
          }
          switchValue={props.experience === 'advanced'}
          onSwitchChange={(next) => props.onExperienceChange(next ? 'advanced' : 'simple')}
          switchAccessibilityLabel="Modo avanzado"
        />
        <GroupDivider />
        <SettingsRow
          title="Recordatorios"
          icon="bell"
          onPress={props.onOpenRecordatorios}
          switchValue={props.remindersEnabled}
          onSwitchChange={props.onRemindersToggle}
          switchAccessibilityLabel="Activar recordatorios"
        />
        {props.reminderPermissionMissing ? (
          <View layout={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
            <Button
              title="Activar notificaciones"
              variant="tonal"
              size="sm"
              fullWidth
              onPress={props.onRequestReminderPermission}
            />
          </View>
        ) : null}
        {props.reminderPermissionMissing ? <GroupDivider /> : null}
        <SettingsRow
          title="Días de pago"
          icon="calendar"
          value={paydayValue(props.payCycleDays)}
          isLast
          onPress={props.onOpenDiasPago}
        />
      </Card>

      {props.showOverlay ? (
        <Card variant="surface" padding={0}>
          <SettingsRow
            title="Botón flotante"
            icon="plus"
            subtitle={props.overlaySubtitle}
            switchValue={props.overlayEnabled}
            onSwitchChange={props.onOverlayToggle}
            switchAccessibilityLabel="Botón flotante sobre otras apps"
            isLast={props.overlayPermission}
          />
          {!props.overlayPermission ? (
            <View layout={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
              <Button
                title="Dar permiso"
                accessibilityLabel="Permitir mostrarse sobre otras apps"
                variant="secondary"
                fullWidth
                onPress={props.onOverlayGrantPermission}
              />
            </View>
          ) : null}
          <View layout={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              Requiere una notificación permanente mientras la burbuja esté activa.
            </Text>
          </View>
        </Card>
      ) : null}
    </View>
  )
}
