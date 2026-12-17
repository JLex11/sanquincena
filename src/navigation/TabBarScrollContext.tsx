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
import {
  createTabBarScrollState,
  expandTabBarScroll,
  resetTabBarScroll,
  stepTabBarScroll,
  type TabBarScrollState,
} from './tabBarScrollState'

type CollapsedListener = (collapsed: boolean) => void

interface TabBarScrollController {
  reportScroll: (y: number) => void
  expand: () => void
  reset: () => void
  getCollapsed: () => boolean
  subscribe: (listener: CollapsedListener) => () => void
}

const noopController: TabBarScrollController = {
  reportScroll: () => {},
  expand: () => {},
  reset: () => {},
  getCollapsed: () => false,
  subscribe: () => () => {},
}

const TabBarScrollContext = createContext<TabBarScrollController>(noopController)

export function TabBarScrollProvider({
  activeTabKey,
  children,
}: {
  activeTabKey: string | undefined
  children: ReactNode
}) {
  const stateRef = useRef<TabBarScrollState>(createTabBarScrollState())
  const listenersRef = useRef<Set<CollapsedListener>>(new Set())

  const commit = useCallback((next: TabBarScrollState) => {
    const prevCollapsed = stateRef.current.collapsed
    stateRef.current = next
    if (prevCollapsed !== next.collapsed) {
      for (const listener of listenersRef.current) {
        listener(next.collapsed)
      }
    }
  }, [])

  const controller = useMemo<TabBarScrollController>(
    () => ({
      reportScroll: (y: number) => {
        commit(stepTabBarScroll(stateRef.current, y))
      },
      expand: () => {
        commit(expandTabBarScroll(stateRef.current))
      },
      reset: () => {
        commit(resetTabBarScroll())
      },
      getCollapsed: () => stateRef.current.collapsed,
      subscribe: (listener: CollapsedListener) => {
        listenersRef.current.add(listener)
        return () => {
          listenersRef.current.delete(listener)
        }
      },
    }),
    [commit],
  )

  useEffect(() => {
    void activeTabKey
    controller.reset()
  }, [activeTabKey, controller])

  return <TabBarScrollContext.Provider value={controller}>{children}</TabBarScrollContext.Provider>
}

export function useTabBarScrollReporter() {
  return useContext(TabBarScrollContext)
}

export function useTabBarCollapsed() {
  const controller = useContext(TabBarScrollContext)
  const [collapsed, setCollapsed] = useState(() => controller.getCollapsed())

  useEffect(() => {
    setCollapsed(controller.getCollapsed())
    return controller.subscribe(setCollapsed)
  }, [controller])

  return {
    collapsed,
    expand: controller.expand,
    reset: controller.reset,
  }
}
