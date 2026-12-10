import { type Image, ImageFactory } from 'nitro-ui-renderer/hybrids'
import { useEffect, useState } from 'react'
import { pocketQrAbsolutePath } from '../../state/pocketQrFiles'

export type PocketQrImageState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; image: Image }
  | { status: 'missing' }

/**
 * Loads a pocket receiving-QR image from the native pocket-QR store, keeping
 * loading distinct from missing (a backup restored on another device) and
 * clearing the previous image as soon as the file name changes. The renderer
 * caches decoded images per path, so reopening the editor does not re-decode.
 */
export function usePocketQrImageState(fileName: string | undefined): PocketQrImageState {
  const [state, setState] = useState<PocketQrImageState>({ status: 'idle' })

  useEffect(() => {
    if (fileName === undefined || fileName === '') {
      setState({ status: 'idle' })
      return
    }
    const path = pocketQrAbsolutePath(fileName)
    if (path === '') {
      setState({ status: 'missing' })
      return
    }
    setState({ status: 'loading' })
    let alive = true
    ImageFactory.loadFromFileAsync(path)
      .then((loaded) => {
        if (alive) setState({ status: 'ready', image: loaded })
      })
      .catch(() => {
        if (alive) setState({ status: 'missing' })
      })
    return () => {
      alive = false
    }
  }, [fileName])

  return state
}

/** Image-only convenience for callers that only need the picture. */
export function usePocketQrImage(fileName: string | undefined): Image | undefined {
  const state = usePocketQrImageState(fileName)
  return state.status === 'ready' ? state.image : undefined
}
