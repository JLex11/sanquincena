import {
  ScrollView,
  ScrollViewContent,
  useKeyboardInset,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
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
import { useTheme } from '../../theme/tokens'
import { useAppKeyboardInset } from './KeyboardInsetContext'
import { MenuSurface } from './MenuSurface'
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
  /** Only set when the menu is taller than the space and must scroll. */
  height?: number
  scrollHeight?: number
}

const FieldActionMenuContext = createContext<FieldActionMenuController | null>(null)

/** Returns the sheet-level host for field quick-action menus, if there is one. */
export function useFieldActionMenuHost(): FieldActionMenuController | null {
  return useContext(FieldActionMenuContext)
}

const MENU_WIDTH = 248
const MENU_GAP = 6
const EDGE_MARGIN = 12
const MIN_PANEL_HEIGHT = 160
const PANEL_CHROME = 10
const ROW_GAP = 2

function estimateMenuHeight(actions: readonly FieldQuickAction[]): number {
  const rows = actions.reduce((height, action) => height + (action.detail ? 44 : 40), 0)
  return rows + Math.max(0, actions.length - 1) * ROW_GAP + PANEL_CHROME
}

/**
 * Hosts field quick-action menus at the sheet root so they float over the form
 * without taking layout space, with a scrim that dismisses them.
 */
export function FieldActionMenuHost({ children }: { children: ReactNode }) {
  const { colors, radii, spacing } = useTheme()
  const keyboardInset = Math.max(useKeyboardInset(), useAppKeyboardInset())
  const hostRef = useRef<ViewRef | null>(null)
  const backdropRef = useRef<ViewRef | null>(null)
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

    const menuHeight = estimateMenuHeight(request.actions)
    const anchorTop = anchorFrame.y - hostFrame.y
    const anchorBottom = anchorTop + anchorFrame.height
    const maxPanelHeight = Math.max(80, hostFrame.height - EDGE_MARGIN * 2)
    const belowSpace = Math.max(0, hostFrame.height - EDGE_MARGIN - (anchorBottom + MENU_GAP))
    const aboveSpace = Math.max(0, anchorTop - EDGE_MARGIN - MENU_GAP)
    // Prefer the side that fits the whole menu; otherwise the roomier one.
    const useBelow =
      menuHeight <= belowSpace || (menuHeight > aboveSpace && belowSpace >= aboveSpace)
    const chosenSpace = useBelow ? belowSpace : aboveSpace
    const panelHeight = Math.min(
      menuHeight,
      maxPanelHeight,
      Math.max(chosenSpace, MIN_PANEL_HEIGHT),
    )
    const scrollable = menuHeight > panelHeight + 0.5
    const rawTop = useBelow ? anchorBottom + MENU_GAP : anchorTop - panelHeight - MENU_GAP
    const top = Math.min(
      Math.max(EDGE_MARGIN, rawTop),
      Math.max(EDGE_MARGIN, hostFrame.height - panelHeight - EDGE_MARGIN),
    )

    setMenu({
      ...request,
      owner,
      top,
      left,
      width,
      origin: useBelow ? 'top-right' : 'bottom-right',
      height: scrollable ? panelHeight : undefined,
      scrollHeight: scrollable ? panelHeight - PANEL_CHROME : undefined,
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

  const rows = menu
    ? menu.actions.map((action, index) => (
        <QuickActionRow
          key={action.id ?? action.label}
          action={action}
          index={index}
          onSelect={selectAction}
        />
      ))
    : null

  return (
    <FieldActionMenuContext.Provider value={controller}>
      <View ref={hostRef} layout={{ flex: 1 }}>
        <View ref={backdropRef} layout={{ flex: 1 }}>
          {children}
        </View>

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
              ...(menu.height !== undefined ? { height: menu.height } : {}),
            }}
          >
            <MenuSurface
              fill={menu.height !== undefined}
              layout={{}}
              cornerRadius={radii.lg}
              blurSourceRef={backdropRef}
              contentLayout={{ padding: spacing.xs, overflow: 'hidden' }}
            >
              {menu.scrollHeight !== undefined ? (
                <ScrollView
                  layout={{ height: menu.scrollHeight }}
                  showsVerticalScrollIndicator
                  isNestedScrollingEnabled
                >
                  <ScrollViewContent>
                    <View layout={{ gap: ROW_GAP }}>{rows}</View>
                  </ScrollViewContent>
                </ScrollView>
              ) : (
                <View layout={{ gap: ROW_GAP }}>{rows}</View>
              )}

              {menu.scrollHeight !== undefined ? (
                <>
                  <View
                    isUserInteractionEnabled={false}
                    layout={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      height: 12,
                    }}
                    style={{
                      background: {
                        type: 'linear-gradient',
                        colors: [`${colors.surfaceFade}F2`, `${colors.surfaceFade}00`],
                        start: { x: 0.5, y: 0 },
                        end: { x: 0.5, y: 1 },
                      },
                    }}
                  />
                  <View
                    isUserInteractionEnabled={false}
                    layout={{
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      height: 12,
                    }}
                    style={{
                      background: {
                        type: 'linear-gradient',
                        colors: [`${colors.surfaceFade}00`, `${colors.surfaceFade}F2`],
                        start: { x: 0.5, y: 0 },
                        end: { x: 0.5, y: 1 },
                      },
                    }}
                  />
                </>
              ) : null}
            </MenuSurface>
          </PopupMenu>
        ) : null}
      </View>
    </FieldActionMenuContext.Provider>
  )
}
