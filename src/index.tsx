import 'nitro-ui-runtime'
import { QuickAddOverlay } from 'app-quickaddoverlay'
import { Application, renderRoot, ViewController, Window } from 'nitro-ui-renderer'
import { createElement } from 'react'
import { App } from './App'
import { QuickAddOverlayApp } from './quickadd/QuickAddOverlayApp'

const quickAddOverlay = new QuickAddOverlay()

Application.registerRoot((scene) => {
  const isOverlay = quickAddOverlay.isOverlayLaunch()
  const controller = new ViewController()
  // The translucent quick-add Activity must let the app behind it show through.
  controller.view.setBackgroundColor(isOverlay ? 0x00000000 : 0xffffffff)
  renderRoot(createElement(isOverlay ? QuickAddOverlayApp : App), controller)
  return new Window(scene, controller)
})
