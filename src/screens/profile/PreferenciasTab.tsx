import { Text, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { Button, SegmentedControl, type SegmentedOption, SettingsRow } from '../../components/ui'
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
  onOpenPrestaciones: () => void
  onOpenRespaldo: () => void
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

function paydayValue(days: readonly number[]): string {
  const choice = paydayChoiceForDays(days)
  if (choice === '15/30') return '15 y 30'
  if (choice === '30') return 'Día 30'
  if (choice === '15') return 'Día 15'
  return describePaymentDays(days)
}

export function PreferenciasTab(props: PreferenciasTabProps) {
  const { colors, spacing, typography } = useTheme()
  const [expanded, setExpanded] = useState<'theme' | 'mode' | 'horizon'>()
  return (
    <View layout={{ gap: spacing.md }}>
      <Text {...typography.headlineMd} color={colors.onSurface}>
        Preferencias
      </Text>
      <View>
        <SettingsRow
          tonal
          isLast
          title="Apariencia"
          icon="moon"
          value={THEME_OPTIONS.find((option) => option.value === props.themeMode)?.label}
          onPress={() => setExpanded(expanded === 'theme' ? undefined : 'theme')}
        />
        {expanded === 'theme' ? (
          <SegmentedControl<ThemeMode>
            variant="tonal"
            options={THEME_OPTIONS}
            value={props.themeMode}
            onChange={props.onThemeChange}
            fullWidth
          />
        ) : null}
        <SettingsRow
          tonal
          isLast
          title="Experiencia"
          icon="sliders"
          value={props.experience === 'advanced' ? 'Avanzada' : 'Simple'}
          onPress={() => setExpanded(expanded === 'mode' ? undefined : 'mode')}
        />
        {expanded === 'mode' ? (
          <View layout={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
            <SegmentedControl<ExperienceMode>
              variant="tonal"
              fullWidth
              value={props.experience}
              options={[
                { label: 'Simple', value: 'simple' },
                { label: 'Avanzada', value: 'advanced' },
              ]}
              onChange={props.onExperienceChange}
            />
            <Text {...typography.bodySm} color={colors.onSurfaceVariant}>
              La experiencia avanzada incluye escenarios, tasas y opciones legales.
            </Text>
          </View>
        ) : null}
        <SettingsRow
          tonal
          isLast
          title="Horizonte"
          icon="timeline"
          value={props.horizonDays === 90 ? '90 días' : '12 meses'}
          onPress={() => setExpanded(expanded === 'horizon' ? undefined : 'horizon')}
        />
        {expanded === 'horizon' ? (
          <SegmentedControl<'90' | '365'>
            variant="tonal"
            options={HORIZON_OPTIONS}
            value={props.horizonDays === 90 ? '90' : '365'}
            onChange={(val) => props.onHorizonChange(val === '90' ? 90 : 365)}
            fullWidth
          />
        ) : null}
        <SettingsRow
          tonal
          isLast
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
      </View>
      <GroupDivider />
      <Text {...typography.headlineMd} color={colors.onSurface}>
        Tu dinero
      </Text>
      <View>
        <SettingsRow
          tonal
          title="Días de pago"
          icon="calendar"
          value={paydayValue(props.payCycleDays)}
          isLast
          onPress={props.onOpenDiasPago}
        />
        <SettingsRow
          tonal
          isLast
          title="Prestaciones"
          icon="briefcase"
          onPress={props.onOpenPrestaciones}
        />
      </View>
      <GroupDivider />
      <SettingsRow
        tonal
        isLast
        title="Respaldo de datos"
        icon="clipboard"
        onPress={props.onOpenRespaldo}
      />

      {props.showOverlay ? (
        <View>
          <SettingsRow
            tonal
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
        </View>
      ) : null}
    </View>
  )
}
