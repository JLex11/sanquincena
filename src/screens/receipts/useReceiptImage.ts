import { type Image, ImageFactory } from 'nitro-ui-renderer/hybrids'
import { useEffect, useState } from 'react'
import { useReceipts } from '../../state/ReceiptStore'

/**
 * Loads a stored receipt image at screen resolution. The renderer caches the
 * decoded image per path, so list scrolling does not re-decode the same file.
 */
export function useReceiptImage(fileName: string | undefined): Image | undefined {
  const { imagePath } = useReceipts()
  const [image, setImage] = useState<Image | undefined>(undefined)

  useEffect(() => {
    if (fileName === undefined) {
      setImage(undefined)
      return
    }
    const path = imagePath(fileName)
    if (path === '') {
      setImage(undefined)
      return
    }

    let alive = true
    ImageFactory.loadFromFileAsync(path)
      .then((loaded) => {
        if (alive) setImage(loaded)
      })
      .catch(() => {
        if (alive) setImage(undefined)
      })
    return () => {
      alive = false
    }
  }, [fileName, imagePath])

  return image
}
