import { FloatingHeader, FloatingIconButton } from '../../../components/ui'

export interface ChatHeaderProps {
  onClose: () => void
  onNew: () => void
  canReset: boolean
  /** Archived conversations available to resume. Zero or undefined hides the action. */
  archivedCount?: number
  /** Opens the resumable conversation history sheet. */
  onOpenHistory?: () => void
}

function historyAccessibilityLabel(count: number): string {
  return `Historial, ${count} ${count === 1 ? 'conversación' : 'conversaciones'}`
}

/**
 * Edge-to-edge assistant header. It reuses the floating header of the tab
 * screens so the conversation scrolls behind the same pills and top veil.
 *
 * Conversation actions (new, history) sit at the top-left and close at the
 * top-right, so both sides stay balanced and the title remains centered;
 * `FloatingHeader` reserves the larger side on both ends, which keeps the
 * title centered even when the opt-in history pill appears.
 *
 * The history action is opt-in: AssistantScreen keeps working without the new
 * props, and the pill only appears when there is something to resume.
 */
export function ChatHeader({
  onClose,
  onNew,
  canReset,
  archivedCount,
  onOpenHistory,
}: ChatHeaderProps) {
  const canOpenHistory =
    onOpenHistory !== undefined &&
    archivedCount !== undefined &&
    Number.isFinite(archivedCount) &&
    archivedCount > 0

  return (
    <FloatingHeader
      title="Asistente"
      showAvatarMenu={false}
      showSidebarButton={false}
      leftContent={
        <>
          <FloatingIconButton
            icon="plus"
            accessibilityLabel="Nueva conversación"
            accessibilityIdentifier="assistant-new-conversation"
            disabled={!canReset}
            onPress={onNew}
          />
          {canOpenHistory ? (
            <FloatingIconButton
              icon="clock"
              accessibilityLabel={historyAccessibilityLabel(archivedCount)}
              onPress={onOpenHistory}
            />
          ) : null}
        </>
      }
      rightContent={
        <FloatingIconButton
          icon="close"
          accessibilityLabel="Cerrar asistente"
          accessibilityIdentifier="assistant-close"
          onPress={onClose}
        />
      }
    />
  )
}
