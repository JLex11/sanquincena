internal import NitroModules
internal import NitroUIRenderer
import Foundation
import QuartzCore
import UIKit

final class HybridRiverLight: HybridRiverLightSpec {
  func attach(target: any HybridViewSpec, stop: Double, night: Bool) throws {
    DispatchQueue.main.async {
      let host = target.view
      host.subviews.compactMap { $0 as? RiverLightView }.forEach { $0.removeFromSuperview() }
      let overlay = RiverLightView(frame: host.bounds)
      overlay.stop = Int(min(3, max(0, stop)))
      overlay.night = night
      overlay.isUserInteractionEnabled = false
      overlay.accessibilityElementsHidden = true
      overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      host.addSubview(overlay)
    }
  }

  func detach(target: any HybridViewSpec) throws {
    DispatchQueue.main.async {
      target.view.subviews.compactMap { $0 as? RiverLightView }.forEach { $0.removeFromSuperview() }
    }
  }
}

private final class RiverLightView: UIView {
  var stop = 0
  var night = false
  private let duration: CFTimeInterval = 3.6
  private var observers: [NSObjectProtocol] = []
  private var pending: DispatchWorkItem?
  private weak var pulse: CALayer?
  private var cycle = 0

  override func didMoveToWindow() {
    super.didMoveToWindow()
    cancel()
    let center = NotificationCenter.default
    observers.forEach { center.removeObserver($0) }
    observers.removeAll()
    guard let scene = window?.windowScene else { return }
    for name in [UIScene.didActivateNotification, UIScene.willDeactivateNotification,
                 UIAccessibility.reduceMotionStatusDidChangeNotification,
                 Notification.Name.NSProcessInfoPowerStateDidChange] {
      let isSceneEvent = name == UIScene.didActivateNotification || name == UIScene.willDeactivateNotification
      observers.append(center.addObserver(forName: name, object: isSceneEvent ? scene : nil, queue: .main) {
        [weak self] notification in
        self?.cancel()
        if notification.name != UIScene.willDeactivateNotification { self?.schedule(after: 2) }
      })
    }
    schedule(after: 2)
  }

  private var canAnimate: Bool {
    window?.windowScene?.activationState == .foregroundActive &&
      !UIAccessibility.isReduceMotionEnabled && !ProcessInfo.processInfo.isLowPowerModeEnabled
  }

  private func cancel() {
    pending?.cancel()
    pending = nil
    pulse?.removeFromSuperlayer()
    pulse = nil
  }

  // Only wake at the start of a pulse. The compositor interpolates the layers
  // and releases them at completion, leaving no animation in the quiet interval.
  private func schedule(after delay: TimeInterval) {
    guard canAnimate else { return }
    let task = DispatchWorkItem { [weak self] in
      guard let self, self.canAnimate else { return }
      if !self.bounds.isEmpty { self.play() }
      self.schedule(after: self.duration + 32)
    }
    pending = task
    DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: task)
  }

  private func play() {
    let artwork = CALayer()
    artwork.bounds = CGRect(x: 0, y: 0, width: 390, height: 219)
    artwork.position = CGPoint(x: bounds.midX, y: bounds.midY)
    artwork.setAffineTransform(CGAffineTransform(scaleX: bounds.width / 390, y: bounds.height / 219))
    pulse = artwork
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    CATransaction.setCompletionBlock { [weak artwork] in artwork?.removeFromSuperlayer() }
    layer.addSublayer(artwork)

    let halo = CAGradientLayer()
    let light = night ? UIColor(red: 0.7, green: 0.83, blue: 1, alpha: 1)
                      : UIColor(red: 1, green: 0.91, blue: 0.62, alpha: 1)
    halo.type = .radial
    halo.colors = [light.cgColor, light.withAlphaComponent(0).cgColor]
    halo.startPoint = CGPoint(x: 0.5, y: 0.5)
    halo.endPoint = CGPoint(x: 1, y: 1)
    halo.bounds = CGRect(x: 0, y: 0, width: 142, height: 124)
    halo.position = CGPoint(x: 211.5 - CGFloat(stop) * 12, y: 68)
    halo.opacity = 0
    artwork.addSublayer(halo)
    animate(halo, "opacity", [0, 0.13, 0], duration)

    let water: [CGFloat] = [208, 235, 264, 282]
    let rippleX: [CGFloat] = [-8, 3, -4]
    for i in 0..<3 {
      let path = CGMutablePath()
      for (x, y, width) in [(0, 0, 8), (-7, 2, 3), (10, 4, 4)] {
        path.addEllipse(in: CGRect(x: CGFloat(x), y: CGFloat(y), width: CGFloat(width), height: 0.85))
      }
      let glint = CAShapeLayer()
      glint.path = path
      glint.fillColor = UIColor.white.cgColor
      glint.position = CGPoint(x: water[stop] + rippleX[i], y: CGFloat(148 + 8 * i))
      glint.opacity = 0
      artwork.addSublayer(glint)
      let delay = Double(i) * 0.59
      animate(glint, "opacity", [0, 0.38, 0.09, 0.23, 0], 2.2, delay)
      animate(glint, "transform.translation.x", [-2, 2], 2.2, delay)
    }
    if cycle.isMultiple(of: 3) {
      for i in 0..<2 {
        let wings = CGMutablePath()
        wings.move(to: CGPoint(x: -4, y: -2))
        wings.addQuadCurve(to: .zero, control: CGPoint(x: -1, y: -2))
        wings.addQuadCurve(to: CGPoint(x: 4, y: -2), control: CGPoint(x: 1, y: -2))
        let bird = CAShapeLayer()
        bird.path = wings
        bird.strokeColor = night ? UIColor(red: 0.79, green: 0.86, blue: 0.97, alpha: 0.75).cgColor
                                 : UIColor(red: 0.14, green: 0.2, blue: 0.28, alpha: 1).cgColor
        bird.lineWidth = 0.8
        bird.fillColor = nil
        bird.opacity = 0
        bird.position = CGPoint(x: CGFloat(130 - 11 * i), y: CGFloat(44 - 6 * i))
        bird.transform = CATransform3DMakeScale(i == 0 ? 1.1 : 0.8, 1, 1)
        artwork.addSublayer(bird)
        animate(bird, "opacity", [0, 0.52, 0.55, 0], duration)
        animate(bird, "transform.translation.x", [0, i == 0 ? 48 : 46], duration)
        animate(bird, "transform.translation.y", [0, -4, -2], duration)
        animate(bird, "transform.scale.y", [1, 0.1, 1, 0.25, 1, 0.1, 1, 0.2, 1],
                duration - Double(i) * 0.25)
      }
    }
    cycle += 1
    CATransaction.commit()
  }

  private func animate(_ target: CALayer, _ key: String, _ values: [Double],
                       _ seconds: CFTimeInterval, _ delay: CFTimeInterval = 0) {
    let animation = CAKeyframeAnimation(keyPath: key)
    animation.values = values
    animation.duration = seconds
    animation.beginTime = target.convertTime(CACurrentMediaTime(), from: nil) + delay
    animation.preferredFrameRateRange = CAFrameRateRange(minimum: 15, maximum: 30, preferred: 24)
    target.add(animation, forKey: key)
  }
}
