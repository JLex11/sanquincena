import { useKeyboardInset, View, type ViewRef } from 'nitro-ui-renderer'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../theme/tokens'
import { useAppKeyboardInset } from './KeyboardInsetContext'
import { PopupMenu, type PopupMenuOrigin, PopupScrim } from './PopupMenu'
import { type FieldQuickAction, QuickActionRow } from './QuickActionRow'

export interface FieldActionMenuRequest {
  /** Trigger view the panel is anchored to. */
  anchor: ViewRef
  actions: readonly FieldQuickAction[]
  onSelect: (action: FieldQuickAction) => void
  /** Closes the owner's open state when the host dismisses without a selection. */
  onDismiss?: () => void
}

export interface FieldActionMenuController {
  open: (owner: object, request: FieldActionMenuRequest) => void
  close: (owner: object) => void
}

interface ActiveFieldActionMenu extends FieldActionMenuRequest {
  owner: object
  top: number
  left: number
  width: number
  origin: PopupMenuOrigin
}

const FieldActionMenuContext = createContext<FieldActionMenuController | null>(null)

/** Returns the sheet-level host for field quick-action menus, if there is one. */
export function useFieldActionMenuHost(): FieldActionMenuController | null {
  return useContext(FieldActionMenuContext)
}

const MENU_WIDTH = 248
const MENU_GAP = 6
const EDGE_MARGIN = 12

function estimateMenuHeight(actions: readonly FieldQuickAction[]): number {
  const rows = actions.reduce((height, action) => height + (action.detail ? 44 : 40), 0)
  return rows + Math.max(0, actions.length - 1) * 2 + 12
}

/**
 * Hosts field quick-action menus at the sheet root so they float over the form
 * without taking layout space, with a scrim that dismisses them.
 */
export function FieldActionMenuHost({ children }: { children: ReactNode }) {
  const { colors, radii, spacing } = useTheme()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  const hostRef = useRef<ViewRef | null>(null)
  const [menu, setMenu] = useState<ActiveFieldActionMenu | null>(null)
  const [open, setOpen] = useState(false)
  const menuRef = useRef<ActiveFieldActionMenu | null>(menu)
  const pendingRef = useRef<{
    owner: object
    request: FieldActionMenuRequest
  } | null>(null)
  const keyboardInsetRef = useRef(keyboardInset)
  menuRef.current = menu
  keyboardInsetRef.current = keyboardInset

  const showMenu = useCallback((owner: object, request: FieldActionMenuRequest) => {
    const host = hostRef.current
    if (!host) return
    const hostFrame = host.getFrameInWindow()
    const anchorFrame = request.anchor.getFrameInWindow()
    if (hostFrame.width <= 0 || anchorFrame.width <= 0) return

    const width = Math.min(MENU_WIDTH, Math.max(160, hostFrame.width - EDGE_MARGIN * 2))
    const anchorRight = anchorFrame.x + anchorFrame.width - hostFrame.x
    const maxLeft = Math.max(EDGE_MARGIN, hostFrame.width - width - EDGE_MARGIN)
    const left = Math.min(Math.max(anchorRight - width, EDGE_MARGIN), maxLeft)

    const height = estimateMenuHeight(request.actions)
    const belowTop = anchorFrame.y + anchorFrame.height - hostFrame.y + MENU_GAP
    const bottomLimit = hostFrame.height - EDGE_MARGIN
    const fitsBelow = belowTop + height <= bottomLimit
    const aboveTop = anchorFrame.y - hostFrame.y - height - MENU_GAP
    const top = fitsBelow
      ? belowTop
      : Math.min(Math.max(EDGE_MARGIN, aboveTop), Math.max(EDGE_MARGIN, bottomLimit - height))

    setMenu({
      ...request,
      owner,
      top,
      left,
      width,
      origin: fitsBelow ? 'top-right' : 'bottom-right',
    })
    setOpen(true)
  }, [])

  const controller = useMemo<FieldActionMenuController>(
    () => ({
      open(owner, request) {
        // Measure only once the keyboard has finished resizing the sheet, or the
        // anchor would be stale by the time the panel appears.
        if (keyboardInsetRef.current > 0) {
          pendingRef.current = { owner, request }
          return
        }
        showMenu(owner, request)
      },
      close(owner) {
        if (pendingRef.current?.owner === owner) pendingRef.current = null
        if (menuRef.current?.owner !== owner) return
        setOpen(false)
      },
    }),
    [showMenu],
  )

  useEffect(() => {
    if (keyboardInset > 0) return
    const pending = pendingRef.current
    if (!pending) return
    pendingRef.current = null
    showMenu(pending.owner, pending.request)
  }, [keyboardInset, showMenu])

  const dismiss = useCallback(() => {
    setOpen(false)
    menuRef.current?.onDismiss?.()
  }, [])

  const selectAction = useCallback((action: FieldQuickAction) => {
    setOpen(false)
    menuRef.current?.onSelect(action)
  }, [])

  const handleClosed = useCallback(() => {
    setMenu(null)
  }, [])

  return (
    <FieldActionMenuContext.Provider value={controller}>
      <View ref={hostRef} layout={{ flex: 1 }}>
        {children}

        <PopupScrim active={open} onDismiss={dismiss} />

        {menu ? (
          <PopupMenu
            open={open}
            origin={menu.origin}
            translateZ={12}
            onClosed={handleClosed}
            layout={{
              position: 'absolute',
              top: menu.top,
              left: menu.left,
              width: menu.width,
              gap: 2,
              padding: spacing.xs,
              ...hairlineBorderLayout(1),
            }}
            style={{
              background: colors.surface,
              cornerRadius: radii.lg,
              ...hairlineBorderStyle(colors, colors.outlineVariant),
            }}
          >
            {menu.actions.map((action, index) => (
              <QuickActionRow
                key={action.label}
                action={action}
                index={index}
                onSelect={selectAction}
              />
            ))}
          </PopupMenu>
        ) : null}
      </View>
    </FieldActionMenuContext.Provider>
  )
}
