import 'nitro-ui-runtime'
import { MessageInbox } from 'app-messageinbox'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Appearance, Application, renderRoot, ViewController, Window } from 'nitro-ui-renderer'
import { type ComponentType, createElement } from 'react'

declare const require: (specifier: string) => unknown

// Match primaryContainer and the native launch window/splash backgrounds so
// cold start transitions seamlessly into Hoy without a white or gray flash.
const LIGHT_BACKGROUND = 0xe6f4eeff
const DARK_BACKGROUND = 0x1e3a2fff

const quickAddOverlay = new QuickAddOverlay()
const inboxAction = new MessageInbox()

Application.registerRoot((scene) => {
  const isAction = inboxAction.isInboxActionLaunch()
  const isOverlay = quickAddOverlay.isOverlayLaunch()
  const controller = new ViewController()
  if (isAction || isOverlay) {
    // The translucent quick-add and confirmation Activities must let the app
    // behind them show through.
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
  // init, so the :quickadd and :inboxaction processes never evaluate the main
  // app graph (and vice versa). Keep the specifiers as string literals.
  const RootComponent: ComponentType = isAction
    ? (require('./inboxaction/InboxActionApp') as { InboxActionApp: ComponentType }).InboxActionApp
    : isOverlay
      ? (require('./quickadd/QuickAddOverlayApp') as { QuickAddOverlayApp: ComponentType })
          .QuickAddOverlayApp
      : (require('./App') as { App: ComponentType }).App
  renderRoot(createElement(RootComponent), controller)
  return new Window(scene, controller)
})
