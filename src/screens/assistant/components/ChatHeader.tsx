import {
  FloatingHeader,
  type FloatingHeaderProps,
  FloatingIconButton,
} from '../../../components/ui'

interface ChatHeaderProps {
  scroll: FloatingHeaderProps['scroll']
  onNew: () => void
  canReset: boolean
  archivedCount: number
  onOpenHistory: () => void
  historyVisible: boolean
  onToggleHistory?: () => void
}

export function ChatHeader({
  scroll,
  onNew,
  canReset,
  archivedCount,
  onOpenHistory,
  historyVisible,
  onToggleHistory,
}: ChatHeaderProps) {
  const items = []
  if (canReset) items.push({ id: 'new', label: 'Nueva conversación', icon: 'plus' as const })
  if (archivedCount)
    items.push({ id: 'history', label: `Historial (${archivedCount})`, icon: 'clock' as const })
  return (
    <FloatingHeader
      title="Asistente"
      scroll={scroll}
      leftContent={
        onToggleHistory ? (
          <FloatingIconButton
            icon={historyVisible ? 'close' : 'clock'}
            accessibilityLabel={historyVisible ? 'Ocultar historial' : 'Mostrar historial'}
            onPress={onToggleHistory}
          />
        ) : undefined
      }
      titleMenu={
        items.length
          ? {
              accessibilityLabel: 'Asistente, opciones de conversación',
              items,
              onSelect: (id) => {
                if (id === 'new') onNew()
                else if (id === 'history') onOpenHistory()
              },
            }
          : undefined
      }
    />
  )
}
