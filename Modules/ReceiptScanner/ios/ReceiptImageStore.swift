internal import Foundation
internal import UIKit
internal import CryptoKit

/**
 * Stores normalized JPEGs in Application Support/Receipts. Only file names are
 * exposed to JS because an iOS app container path can change after an update.
 */
final class ReceiptImageStore {
  private static let maxEdge: CGFloat = 2400
  private static let thumbnailEdge: CGFloat = 480
  private static let jpegQuality: CGFloat = 0.9
  private static let thumbnailQuality: CGFloat = 0.75
  private static let thumbnailSuffix = "_thumb"

  private let fileManager = FileManager.default
  let directory: URL

  init() {
    let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    directory = base.appendingPathComponent("Receipts", isDirectory: true)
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

  func save(image: UIImage) throws -> ScanPage {
    guard image.size.width > 0, image.size.height > 0 else {
      throw RuntimeError("La imagen seleccionada no es válida.")
    }

    let normalized = try normalizedImage(image, maxEdge: Self.maxEdge)
    guard let data = normalized.jpegData(compressionQuality: Self.jpegQuality) else {
      throw RuntimeError("No se pudo guardar la imagen.")
    }

    let id = UUID().uuidString
    let fileName = "\(id).jpg"
    let thumbnailFileName = "\(id)\(Self.thumbnailSuffix).jpg"
    let originalURL = directory.appendingPathComponent(fileName)
    let thumbnailURL = directory.appendingPathComponent(thumbnailFileName)

    do {
      try data.write(to: originalURL, options: .atomic)

      // Scale the thumbnail from the already-normalized image instead of
      // reducing the full-resolution original a second time.
      let thumbnail = try normalizedImage(normalized, maxEdge: Self.thumbnailEdge)
      guard let thumbnailData = thumbnail.jpegData(compressionQuality: Self.thumbnailQuality) else {
        throw RuntimeError("No se pudo guardar la miniatura.")
      }
      try thumbnailData.write(to: thumbnailURL, options: .atomic)

      return ScanPage(
        fileName: fileName,
        thumbnailFileName: thumbnailFileName,
        contentHash: sha256(data),
        width: Double(normalized.size.width),
        height: Double(normalized.size.height)
      )
    } catch {
      try? fileManager.removeItem(at: originalURL)
      try? fileManager.removeItem(at: thumbnailURL)
      throw error
    }
  }

  func delete(fileName: String) throws -> Bool {
    let original = try fileURL(for: fileName)
    let thumbnail = directory.appendingPathComponent(thumbnailName(for: fileName))
    var removed = false
    if fileManager.fileExists(atPath: original.path) {
      try fileManager.removeItem(at: original)
      removed = true
    }
    if fileManager.fileExists(atPath: thumbnail.path) {
      try fileManager.removeItem(at: thumbnail)
    }
    return removed
  }

  func clear() throws -> Bool {
    let files = (try? fileManager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
    for file in files {
      try? fileManager.removeItem(at: file)
    }
    return true
  }

  /// Deletes pages older than `maxAgeDays`. File names in `keepFileNames` are
  /// protected together with their derived thumbnail, so an open receipt in
  /// review never loses the image it still needs for "Reintentar".
  func prune(maxAgeDays: Int, keepFileNames: [String] = []) throws -> Int {
    let protectedNames = Set(keepFileNames)
    let cutoff = Date().addingTimeInterval(-Double(max(1, maxAgeDays)) * 86_400)
    let files =
      (try? fileManager.contentsOfDirectory(
        at: directory,
        includingPropertiesForKeys: [.contentModificationDateKey],
        options: [.skipsHiddenFiles]
      )) ?? []

    var removed = 0
    var originals = Set<String>()
    for file in files where !file.lastPathComponent.contains(Self.thumbnailSuffix) {
      originals.insert(file.lastPathComponent)
    }

    for file in files {
      let name = file.lastPathComponent
      if name.contains(Self.thumbnailSuffix) {
        let originalName = name.replacingOccurrences(of: Self.thumbnailSuffix, with: "")
        // A protected page keeps its thumbnail even if the JPEG is already gone.
        if protectedNames.contains(originalName) || protectedNames.contains(name) {
          continue
        }
        if !originals.contains(originalName) {
          try? fileManager.removeItem(at: file)
        }
        continue
      }
      if protectedNames.contains(name) {
        continue
      }
      let values = try? file.resourceValues(forKeys: [.contentModificationDateKey])
      let modified = values?.contentModificationDate ?? Date.distantPast
      if modified < cutoff {
        try? fileManager.removeItem(at: file)
        let thumbnail = directory.appendingPathComponent(thumbnailName(for: name))
        try? fileManager.removeItem(at: thumbnail)
        removed += 1
      }
    }
    return removed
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

  private func thumbnailName(for fileName: String) -> String {
    let url = URL(fileURLWithPath: fileName)
    let base = url.deletingPathExtension().lastPathComponent
    let ext = url.pathExtension.isEmpty ? "jpg" : url.pathExtension
    return "\(base)\(Self.thumbnailSuffix).\(ext)"
  }

  private func sha256(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
  }

  private func validate(_ fileName: String) throws {
    guard !fileName.isEmpty, !fileName.contains("/"), !fileName.contains("..") else {
      throw RuntimeError("Nombre de archivo inválido.")
    }
  }
}