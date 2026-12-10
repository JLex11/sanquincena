internal import Foundation
internal import UIKit

/**
 * Stores Pocket QR images as PNG in Application Support/PocketQr, excluded
 * from backup like Receipts and kept apart so receipt pruning never deletes
 * them. Only file names are exposed to JS.
 */
final class PocketQrStore {
  private static let maxEdge: CGFloat = 2048

  private let fileManager = FileManager.default
  let directory: URL

  init() {
    let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    directory = base.appendingPathComponent("PocketQr", isDirectory: true)
    try? fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    var mutableDirectory = directory
    try? mutableDirectory.setResourceValues(values)
  }

  func fileURL(for fileName: String) throws -> URL {
    try validate(fileName)
    return directory.appendingPathComponent(fileName)
  }

  func save(image: UIImage) throws -> String {
    guard image.size.width > 0, image.size.height > 0 else {
      throw RuntimeError("La imagen seleccionada no es válida.")
    }

    let normalized = try normalizedImage(image, maxEdge: Self.maxEdge)
    guard let data = normalized.pngData() else {
      throw RuntimeError("No se pudo guardar la imagen.")
    }

    let fileName = "\(UUID().uuidString).png"
    let destination = directory.appendingPathComponent(fileName)
    do {
      try data.write(to: destination, options: .atomic)
    } catch {
      try? fileManager.removeItem(at: destination)
      throw error
    }
    return fileName
  }

  func delete(fileName: String) throws -> Bool {
    let url = try fileURL(for: fileName)
    guard fileManager.fileExists(atPath: url.path) else {
      return false
    }
    try fileManager.removeItem(at: url)
    return true
  }

  func clear() throws -> Bool {
    let files = (try? fileManager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
    for file in files {
      try? fileManager.removeItem(at: file)
    }
    return true
  }

  private func normalizedImage(_ image: UIImage, maxEdge: CGFloat) throws -> UIImage {
    let longest = max(image.size.width, image.size.height)
    let scale = min(1, maxEdge / longest)
    let target = CGSize(
      width: max(1, (image.size.width * scale).rounded()),
      height: max(1, (image.size.height * scale).rounded())
    )
    let format = UIGraphicsImageRendererFormat.default()
    format.scale = 1
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: target, format: format)
    return renderer.image { context in
      UIColor.white.setFill()
      context.fill(CGRect(origin: .zero, size: target))
      image.draw(in: CGRect(origin: .zero, size: target))
    }
  }

  private func validate(_ fileName: String) throws {
    guard !fileName.isEmpty,
      !fileName.contains("/"),
      !fileName.contains("\\"),
      !fileName.contains("..")
    else {
      throw RuntimeError("Nombre de archivo inválido.")
    }
  }
}
