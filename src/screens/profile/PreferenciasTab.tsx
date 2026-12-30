import { Text, View } from 'nitro-ui-renderer'
import { useEffect, useRef, useState } from 'react'
import {
  Button,
  EnteringView,
  SegmentedControl,
  type SegmentedOption,
  SettingsRow,
} from '../../components/ui'
import type { ExperienceMode, ThemeMode } from '../../domain/types'
import { useTheme } from '../../theme/tokens'
import type { paydaySetting } from './perfilTabs'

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
  isBusiness?: boolean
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
  payday: ReturnType<typeof paydaySetting>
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

export function PreferenciasTab(props: PreferenciasTabProps) {
  const { colors, spacing, typography, motion } = useTheme()
  const [expanded, setExpanded] = useState<'theme' | 'mode' | 'horizon'>()
  const [selectedTheme, setSelectedTheme] = useState(props.themeMode)
  const pendingTheme = useRef<ThemeMode | null>(null)
  const themeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onThemeChange = useRef(props.onThemeChange)
  onThemeChange.current = props.onThemeChange
  const applyPendingTheme = () => {
    if (themeTimer.current !== null) clearTimeout(themeTimer.current)
    themeTimer.current = null
    const pending = pendingTheme.current
    pendingTheme.current = null
    if (pending !== null) onThemeChange.current(pending)
  }
  useEffect(
    () => () => {
      if (themeTimer.current !== null) clearTimeout(themeTimer.current)
      const pending = pendingTheme.current
      pendingTheme.current = null
      if (pending !== null) onThemeChange.current(pending)
    },
    [],
  )
  useEffect(() => {
    if (pendingTheme.current === null) setSelectedTheme(props.themeMode)
  }, [props.themeMode])
  const toggleSection = (section: 'theme' | 'mode' | 'horizon') => {
    if (expanded === 'theme') applyPendingTheme()
    setExpanded(expanded === section ? undefined : section)
  }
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
          value={THEME_OPTIONS.find((option) => option.value === selectedTheme)?.label}
          expanded={expanded === 'theme'}
          onPress={() => toggleSection('theme')}
        />
        {expanded === 'theme' ? (
          <EnteringView
            layout={{
              paddingHorizontal: spacing.lg,
              paddingBottom: spacing.md,
              gap: spacing.md,
            }}
          >
            <SegmentedControl<ThemeMode>
              variant="tonal"
              options={THEME_OPTIONS}
              value={selectedTheme}
              onChange={(next) => {
                setSelectedTheme(next)
                if (themeTimer.current !== null) clearTimeout(themeTimer.current)
                pendingTheme.current = next === props.themeMode ? null : next
                themeTimer.current = pendingTheme.current
                  ? setTimeout(applyPendingTheme, motion.surfaceEnter * 1000)
                  : null
              }}
              fullWidth
            />
          </EnteringView>
        ) : null}
        <SettingsRow
          tonal
          isLast
          title="Experiencia"
          icon="sliders"
          value={props.experience === 'advanced' ? 'Avanzada' : 'Simple'}
          expanded={expanded === 'mode'}
          onPress={() => toggleSection('mode')}
        />
        {expanded === 'mode' ? (
          <EnteringView
            layout={{
              paddingHorizontal: spacing.lg,
              paddingBottom: spacing.md,
              gap: spacing.md,
            }}
          >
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
              Simple muestra menos opciones. Aun así, puedes pedirle al asistente que simule un
              crédito. En Avanzada verás los simuladores y las tasas directamente.
            </Text>
          </EnteringView>
        ) : null}
        <SettingsRow
          tonal
          isLast
          title="Horizonte"
          icon="timeline"
          value={props.horizonDays === 90 ? '90 días' : '12 meses'}
          expanded={expanded === 'horizon'}
          onPress={() => toggleSection('horizon')}
        />
        {expanded === 'horizon' ? (
          <EnteringView
            layout={{
              paddingHorizontal: spacing.lg,
              paddingBottom: spacing.md,
              gap: spacing.md,
            }}
          >
            <SegmentedControl<'90' | '365'>
              variant="tonal"
              options={HORIZON_OPTIONS}
              value={props.horizonDays === 90 ? '90' : '365'}
              onChange={(val) => props.onHorizonChange(val === '90' ? 90 : 365)}
              fullWidth
            />
          </EnteringView>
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
          title={props.payday.title}
          icon="calendar"
          subtitle={props.payday.subtitle}
          isLast
          onPress={props.onOpenDiasPago}
        />
        {!props.isBusiness ? (
          <SettingsRow
            tonal
            isLast
            title="Prestaciones"
            icon="briefcase"
            onPress={props.onOpenPrestaciones}
          />
        ) : null}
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
              Desde otras apps puedes registrar gastos, ingresos, transferencias, deudas y cobros.
              La burbuja mantiene una notificación activa.
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  )
}
