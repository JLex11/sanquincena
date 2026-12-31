import { createContext, type RefObject, useContext } from 'react'

// A one-shot cue scoped to this navigator. Never replay it on tab changes or restore.
export const MovementLight = createContext<RefObject<(() => void) | null> | null>(null)

export function useMovementLight() {
  const light = useContext(MovementLight)
  return () => light?.current?.()
}
