import { type Image, ImageFactory } from 'nitro-ui-renderer/hybrids'
import { useEffect, useState } from 'react'
import { pocketQrAbsolutePath } from '../../state/pocketQrFiles'

export type VehiclePhotoImageState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; image: Image }
  | { status: 'missing' }

/**
 * Loads the moto photo from the native image store (the same private store
 * as pocket QRs), keeping loading distinct from missing and clearing the
 * previous image as soon as the file name changes.
 */
export function useVehiclePhotoImageState(fileName: string | undefined): VehiclePhotoImageState {
  const [state, setState] = useState<VehiclePhotoImageState>({ status: 'idle' })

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
export function useVehiclePhoto(fileName: string | undefined): Image | undefined {
  const state = useVehiclePhotoImageState(fileName)
  return state.status === 'ready' ? state.image : undefined
}
