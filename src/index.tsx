import 'nitro-ui-runtime'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Appearance, Application, renderRoot, ViewController, Window } from 'nitro-ui-renderer'
import { type ComponentType, createElement } from 'react'

declare const require: (specifier: string) => unknown

const LIGHT_BACKGROUND = 0xf9f9f9ff
const DARK_BACKGROUND = 0x212121ff

const quickAddOverlay = new QuickAddOverlay()

Application.registerRoot((scene) => {
  const isOverlay = quickAddOverlay.isOverlayLaunch()
  const controller = new ViewController()
  if (isOverlay) {
    // The translucent quick-add Activity must let the app behind it show through.
    controller.view.setBackgroundColor(0x00000000)
  } else {
    const rootColorFor = (scheme: 'light' | 'dark') =>
      scheme === 'dark' ? DARK_BACKGROUND : LIGHT_BACKGROUND
    // Match values/styles.xml and values-night/styles.xml from frame 0 so the
    // initial screen fade never reveals a white root view in dark mode.
    controller.view.setBackgroundColor(rootColorFor(Appearance.getColorScheme()))
    Appearance.addOnColorSchemeChangedListener((scheme) => {
      controller.view.setBackgroundColor(rootColorFor(scheme))
    })
  }
  // Conditional require: the bundler turns each branch into a lazy module
  // init, so the :quickadd process never evaluates the main app graph (and
  // vice versa). Keep both specifiers as string literals.
  const RootComponent: ComponentType = isOverlay
    ? (require('./quickadd/QuickAddOverlayApp') as { QuickAddOverlayApp: ComponentType })
        .QuickAddOverlayApp
    : (require('./App') as { App: ComponentType }).App
  renderRoot(createElement(RootComponent), controller)
  return new Window(scene, controller)
})
