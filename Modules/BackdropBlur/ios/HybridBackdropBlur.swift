internal import NitroModules
import CoreImage
import Foundation
import UIKit

/// One-shot blurred snapshot of the window content, for frosted backdrops.
/// Only the hierarchy draw happens on the main thread; the blur, JPEG encode
/// and file write run on a background queue. The result is a tiny JPEG the JS
/// side renders as a static full-screen image: zero per-frame cost.
final class HybridBackdropBlur: HybridBackdropBlurSpec {
  // One shared context: creating a CIContext per capture recompiles the blur
  // kernels. CIContext rendering is safe to call from multiple threads.
  private static let sharedContext = CIContext()
  private static let processingQueue = DispatchQueue(
    label: "com.sanquincena.backdrop-blur",
    qos: .userInitiated
  )

  func captureBlurredBackdrop(radius: Double) throws -> any Promise<String> {
    let promise = Promise_string.pending()
    DispatchQueue.main.async {
      // drawHierarchy must run on the main thread; everything after the
      // snapshot (Gaussian blur, JPEG encode, disk write) goes to the
      // background queue so opening the sidebar never blocks the main thread.
      guard let snapshot = Self.snapshot() else {
        promise.resolve(result: "")
        return
      }
      Self.processingQueue.async {
        promise.resolve(result: Self.process(snapshot: snapshot, radius: radius))
      }
    }
    return promise
  }

  private static func snapshot() -> UIImage? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first,
          let window = scene.windows.first(where: { $0.isKeyWindow }) ?? scene.windows.first
    else { return nil }
    let bounds = window.bounds
    guard bounds.width > 0, bounds.height > 0 else { return nil }
    let targetWidth: CGFloat = 144
    let scale = min(1, targetWidth / bounds.width)
    let format = UIGraphicsImageRendererFormat()
    format.scale = scale
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: bounds.size, format: format)
    return renderer.image { _ in
      window.drawHierarchy(in: bounds, afterScreenUpdates: false)
    }
  }

  private static func process(snapshot: UIImage, radius: Double) -> String {
    // The renderer format scale above is preserved as the snapshot's scale;
    // it is the same downscale factor the original code used for the radius.
    let scale = snapshot.scale
    guard let cgImage = snapshot.cgImage,
          let filter = CIFilter(name: "CIGaussianBlur")
    else { return "" }
    let ciImage = CIImage(cgImage: cgImage)
    filter.setValue(ciImage, forKey: kCIInputImageKey)
    filter.setValue(max(1.5, CGFloat(radius) * scale), forKey: kCIInputRadiusKey)
    guard let output = filter.outputImage,
          let smallCg = Self.sharedContext.createCGImage(output, from: ciImage.extent),
          let data = UIImage(cgImage: smallCg).jpegData(compressionQuality: 0.85)
    else { return "" }
    do {
      let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("backdrop-blur", isDirectory: true)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let url = dir.appendingPathComponent("backdrop.jpg")
      try data.write(to: url, options: .atomic)
      return url.path
    } catch {
      return ""
    }
  }
}
