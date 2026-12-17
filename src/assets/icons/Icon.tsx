import { Platform } from 'nitro-ui-core'
import type { TabBarIcon, TabBarSymbol } from 'nitro-ui-navigation'
import { Image, type ImageProps } from 'nitro-ui-renderer'
import { ImageFactory, ImageLoader } from 'nitro-ui-renderer/hybrids'
import { type IconDefinition, type IconName, iconCatalog } from './catalog'
import { phosphorFilledImages, phosphorImages } from './generated'

const symbolLoaders = new Map<TabBarSymbol['sfSymbol'], ImageLoader>()

function getSymbolLoader(name: TabBarSymbol['sfSymbol']): ImageLoader {
  const existing = symbolLoaders.get(name)
  if (existing) return existing

  const loader = new ImageLoader(async () => {
    try {
      return ImageFactory.loadFromSymbol(name)
    } catch {
      return ImageFactory.loadFromSymbol('questionmark.circle')
    }
  })
  symbolLoaders.set(name, loader)
  return loader
}

function resolveSymbol(name: IconName, filled: boolean): TabBarSymbol['sfSymbol'] {
  const definition: IconDefinition = iconCatalog[name]
  return filled ? (definition.filledSfSymbol ?? definition.sfSymbol) : definition.sfSymbol
}

export interface IconProps extends Omit<ImageProps, 'image'> {
  name: IconName
  /**
   * Usa la variante rellena para estados activos/seleccionados. En Android
   * siempre está disponible; en iOS cae al glifo normal si el SF Symbol de
   * iOS 16 no tiene versión rellena.
   */
  filled?: boolean
}

export function Icon({ name, filled = false, ...props }: IconProps) {
  // Direct platform branch: evaluating a Platform.select literal on Android
  // would still build every SF Symbol loader (and the literal object) on
  // each render even though only the Phosphor image is ever used there.
  const image =
    Platform.OS === 'ios'
      ? getSymbolLoader(resolveSymbol(name, filled))
      : filled
        ? phosphorFilledImages[name]
        : phosphorImages[name]
  return <Image {...props} image={image} />
}

export function getTabIcon(name: IconName, filled = false): TabBarIcon {
  return Platform.select({
    ios: { sfSymbol: resolveSymbol(name, filled) },
    android: filled ? phosphorFilledImages[name] : phosphorImages[name],
  })
}
