import type { ViewRef } from 'nitro-ui-renderer'
import type { RefObject } from 'react'
import {
  FloatingHeader,
  type FloatingHeaderAction,
  type FloatingHeaderProps,
  FloatingIconButton,
} from '../../../components/ui'

interface ChatHeaderProps {
  scroll: FloatingHeaderProps['scroll']
  blurSourceRef?: RefObject<ViewRef | null>
  onNew: () => void
  canReset: boolean
  archivedCount: number
  onOpenHistory: () => void
  onOpenSettings: () => void
  historyVisible: boolean
  onToggleHistory?: () => void
}

export function ChatHeader({
  scroll,
  blurSourceRef,
  onNew,
  canReset,
  archivedCount,
  onOpenHistory,
  onOpenSettings,
  historyVisible,
  onToggleHistory,
}: ChatHeaderProps) {
  const items: FloatingHeaderAction[] = []
  if (canReset) items.push({ id: 'new', label: 'Nueva conversación', icon: 'plus', onPress: onNew })
  if (archivedCount)
    items.push({
      id: 'history',
      label: `Historial (${archivedCount})`,
      icon: 'clock',
      onPress: onOpenHistory,
    })
  items.push({
    id: 'settings',
    label: 'Ajustes del asistente',
    icon: 'sliders',
    onPress: onOpenSettings,
  })
  return (
    <FloatingHeader
      title="Asistente"
      scroll={scroll}
      blurSourceRef={blurSourceRef}
      leftContent={
        onToggleHistory ? (
          <FloatingIconButton
            icon={historyVisible ? 'close' : 'clock'}
            accessibilityLabel={historyVisible ? 'Ocultar historial' : 'Mostrar historial'}
            onPress={onToggleHistory}
          />
        ) : undefined
      }
      actions={{ items, menuAccessibilityLabel: 'Asistente, opciones de conversación' }}
    />
  )
}
