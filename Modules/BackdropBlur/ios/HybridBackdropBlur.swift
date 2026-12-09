internal import NitroModules
import CoreImage
import Foundation
import UIKit

/// One-shot blurred snapshot of the window content, for frosted backdrops.
/// The capture happens on the main thread; the result is a tiny JPEG the JS
/// side renders as a static full-screen image: zero per-frame cost.
final class HybridBackdropBlur: HybridBackdropBlurSpec {
  func captureBlurredBackdrop(radius: Double) throws -> any Promise<String> {
    let promise = Promise_string.pending()
    DispatchQueue.main.async {
      do {
        promise.resolve(result: try Self.capture(radius: radius))
      } catch {
        promise.resolve(result: "")
      }
    }
    return promise
  }

  private static func capture(radius: Double) throws -> String {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first,
          let window = scene.windows.first(where: { $0.isKeyWindow }) ?? scene.windows.first
    else { return "" }
    let bounds = window.bounds
    guard bounds.width > 0, bounds.height > 0 else { return "" }
    let targetWidth: CGFloat = 144
    let scale = min(1, targetWidth / bounds.width)
    let format = UIGraphicsImageRendererFormat()
    format.scale = scale
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: bounds.size, format: format)
    let snapshot = renderer.image { _ in
      window.drawHierarchy(in: bounds, afterScreenUpdates: false)
    }
    guard let cgImage = snapshot.cgImage,
          let filter = CIFilter(name: "CIGaussianBlur")
    else { return "" }
    let ciImage = CIImage(cgImage: cgImage)
    filter.setValue(ciImage, forKey: kCIInputImageKey)
    filter.setValue(max(1.5, CGFloat(radius) * scale), forKey: kCIInputRadiusKey)
    guard let output = filter.outputImage,
          let smallCg = CIContext().createCGImage(output, from: ciImage.extent),
          let data = UIImage(cgImage: smallCg).jpegData(compressionQuality: 0.85)
    else { return "" }
    let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("backdrop-blur", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let url = dir.appendingPathComponent("backdrop.jpg")
    try data.write(to: url, options: .atomic)
    return url.path
  }
}
