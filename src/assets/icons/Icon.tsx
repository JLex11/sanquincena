import { Platform } from 'nitro-ui-core'
import type { TabBarIcon, TabBarSymbol } from 'nitro-ui-navigation'
import { Image, type ImageProps } from 'nitro-ui-renderer'
import { ImageFactory, ImageLoader } from 'nitro-ui-renderer/hybrids'
import { type IconName, iconCatalog } from './catalog'
import { phosphorImages } from './generated'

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

export interface IconProps extends Omit<ImageProps, 'image'> {
  name: IconName
}

export function Icon({ name, ...props }: IconProps) {
  // Direct platform branch: evaluating a Platform.select literal on Android
  // would still build every SF Symbol loader (and the literal object) on
  // each render even though only the Phosphor image is ever used there.
  const image =
    Platform.OS === 'ios' ? getSymbolLoader(iconCatalog[name].sfSymbol) : phosphorImages[name]
  return <Image {...props} image={image} />
}

export function getTabIcon(name: IconName): TabBarIcon {
  return Platform.select({
    ios: { sfSymbol: iconCatalog[name].sfSymbol },
    android: phosphorImages[name],
  })
}
