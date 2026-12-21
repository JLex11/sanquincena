internal import NitroModules
internal import NitroUIRenderer
import CoreImage
import Foundation
import UIKit

final class HybridBackdropBlur: HybridBackdropBlurSpec {
  // One shared context: creating a CIContext per capture recompiles the blur
  // kernels. CIContext rendering is safe to call from multiple threads.
  private static let sharedContext = CIContext()
  private static let processingQueue = DispatchQueue(
    label: "com.sanquincena.backdrop-blur",
    qos: .userInitiated
  )

  // UIKit samples the live backdrop itself and controls the blur radius by material.
  func attachBlur(source: any HybridViewSpec, target: any HybridViewSpec, radius: Double,
                  cornerRadius: Double, dark: Bool) throws {
    DispatchQueue.main.async {
      let host = target.view
      let blur = host.subviews.first as? UIVisualEffectView ?? UIVisualEffectView(
        effect: UIBlurEffect(style: .systemThinMaterial)
      )
      blur.overrideUserInterfaceStyle = dark ? .dark : .light
      blur.frame = host.bounds
      blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      blur.layer.cornerRadius = CGFloat(cornerRadius)
      blur.clipsToBounds = true
      blur.isUserInteractionEnabled = false
      if blur.superview == nil { host.addSubview(blur) }
    }
  }

  func detachBlur(target: any HybridViewSpec) throws {
    DispatchQueue.main.async {
      (target.view.subviews.first as? UIVisualEffectView)?.removeFromSuperview()
    }
  }

  /// One-shot snapshot for static backdrops. Only the hierarchy draw runs on the main thread.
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
    guard let blurred = filter.outputImage else { return "" }
    // Match the Android backdrop tone boost: more saturated and brighter.
    let tone = CIFilter(name: "CIColorControls")
    tone?.setValue(blurred, forKey: kCIInputImageKey)
    tone?.setValue(1.4, forKey: kCIInputSaturationKey)
    tone?.setValue(0.04, forKey: kCIInputBrightnessKey)
    let output = tone?.outputImage ?? blurred
    guard let smallCg = Self.sharedContext.createCGImage(output, from: ciImage.extent),
          let data = UIImage(cgImage: smallCg).jpegData(compressionQuality: 0.85)
    else { return "" }
    do {
      let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("backdrop-blur", isDirectory: true)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      // Unique per capture: concurrent consumers (sidebar, header, future
      // surfaces) must never overwrite each other's file.
      let url = dir.appendingPathComponent("backdrop-\(UUID().uuidString).jpg")
      try data.write(to: url, options: .atomic)
      Self.pruneSnapshots(in: dir)
      return url.path
    } catch {
      return ""
    }
  }

  /// Keep the cache bounded without deleting a snapshot that may still be loading.
  private static func pruneSnapshots(in directory: URL, keeping keep: Int = 4) {
    let keys: [URLResourceKey] = [.contentModificationDateKey]
    guard let entries = try? FileManager.default.contentsOfDirectory(
      at: directory, includingPropertiesForKeys: keys
    ) else { return }
    let snapshots = entries
      .filter { $0.lastPathComponent.hasPrefix("backdrop-") && $0.pathExtension == "jpg" }
      .sorted { lhs, rhs in
        let left = (try? lhs.resourceValues(forKeys: [.contentModificationDateKey]))?
          .contentModificationDate ?? .distantPast
        let right = (try? rhs.resourceValues(forKeys: [.contentModificationDateKey]))?
          .contentModificationDate ?? .distantPast
        return left > right
      }
    for old in snapshots.dropFirst(keep) {
      try? FileManager.default.removeItem(at: old)
    }
  }
}
