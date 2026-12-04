import { useKeyboardInset } from 'nitro-ui-renderer'
import { createContext, type ReactNode, useContext } from 'react'

const AppKeyboardInsetContext = createContext(0)

/**
 * Measures the keyboard against the app's full-screen root, not against a
 * sheet that may sit above it. A content-sized sheet can report 0 overlap
 * while the keyboard is still open.
 */
export function AppKeyboardInsetProvider({ children }: { children: ReactNode }) {
  const inset = useKeyboardInset()
  return (
    <AppKeyboardInsetContext.Provider value={inset}>{children}</AppKeyboardInsetContext.Provider>
  )
}

export function useAppKeyboardInset(): number {
  return useContext(AppKeyboardInsetContext)
}
