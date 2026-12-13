import { FloatingHeader, type FloatingHeaderProps } from '../../../components/ui'

interface ChatHeaderProps {
  scroll: FloatingHeaderProps['scroll']
  onNew: () => void
  canReset: boolean
  archivedCount: number
  onOpenHistory: () => void
}

export function ChatHeader({
  scroll,
  onNew,
  canReset,
  archivedCount,
  onOpenHistory,
}: ChatHeaderProps) {
  const items = []
  if (canReset) items.push({ id: 'new', label: 'Nueva conversación', icon: 'plus' as const })
  if (archivedCount)
    items.push({ id: 'history', label: `Historial (${archivedCount})`, icon: 'clock' as const })
  return (
    <FloatingHeader
      title="Asistente"
      scroll={scroll}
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
