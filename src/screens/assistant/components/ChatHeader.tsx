import { icons } from '../../../assets/icons'
import { FloatingHeader, FloatingIconButton } from '../../../components/ui'

export interface ChatHeaderProps {
  onClose: () => void
  onNew: () => void
  canReset: boolean
}

/**
 * Edge-to-edge assistant header. It reuses the floating header of the tab
 * screens so the conversation scrolls behind the same pills and top veil.
 */
export function ChatHeader({ onClose, onNew, canReset }: ChatHeaderProps) {
  return (
    <FloatingHeader
      title="Asistente"
      showAvatarMenu={false}
      showSidebarButton={false}
      rightContent={
        <>
          <FloatingIconButton
            icon={icons.plus}
            accessibilityLabel="Nueva conversación"
            disabled={!canReset}
            onPress={onNew}
          />
          <FloatingIconButton
            icon={icons.close}
            accessibilityLabel="Cerrar asistente"
            onPress={onClose}
          />
        </>
      }
    />
  )
}
