import NitroUIRuntime
import SystemAssistant
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  override func sceneDidBecomeActive(_ scene: UIScene) {
    super.sceneDidBecomeActive(scene)
    SystemAssistantBridge.shared.notifyMainAppResumed()
  }
}
