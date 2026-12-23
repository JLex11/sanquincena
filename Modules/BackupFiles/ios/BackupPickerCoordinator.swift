internal import Foundation
internal import NitroModules
internal import UniformTypeIdentifiers
internal import UIKit

final class BackupPickerCoordinator: NSObject, UIDocumentPickerDelegate {
  private var importResult: (any Promise<String>)?
  private var exportResult: (any Promise<Bool>)?
  private var temporaryURL: URL?
  // UIDocumentPicker's delegate is weak, and its caller may release the service
  // while awaiting the result (for example after navigating away).
  private var keepAlive: BackupPickerCoordinator?
  private let onFinish: () -> Void

  init(onFinish: @escaping () -> Void) { self.onFinish = onFinish }

  private func presenter() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    var controller = scenes.first(where: { $0.activationState == .foregroundActive })?.keyWindow?.rootViewController
    while let presented = controller?.presentedViewController { controller = presented }
    return controller
  }

  func open(result: any Promise<String>) {
    guard let presenter = presenter() else { result.reject(error: RuntimeError("No hay una ventana disponible.")); onFinish(); return }
    keepAlive = self
    importResult = result
    let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json, .plainText], asCopy: true)
    picker.delegate = self
    presenter.present(picker, animated: true)
  }

  func save(json: String, result: any Promise<Bool>) {
    saveText(
      json,
      fileName: "SanQuincena-respaldo.json",
      tooLargeMessage: "El respaldo supera el límite de 10 MB y no se puede exportar como archivo.",
      result: result
    )
  }

  func saveCsv(_ csv: String, fileName: String, result: any Promise<Bool>) {
    let baseName = URL(fileURLWithPath: fileName.trimmingCharacters(in: .whitespacesAndNewlines)).lastPathComponent
    let resolved =
      baseName.isEmpty
      ? "sanquincena-movimientos.csv"
      : (baseName.lowercased().hasSuffix(".csv") ? baseName : "\(baseName).csv")
    saveText(
      csv,
      fileName: resolved,
      tooLargeMessage: "El archivo CSV supera el límite de 10 MB y no se puede exportar.",
      result: result
    )
  }

  private func saveText(_ content: String, fileName: String, tooLargeMessage: String, result: any Promise<Bool>) {
    keepAlive = self
    DispatchQueue.global(qos: .userInitiated).async {
      let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
      do {
        guard content.utf8.count <= 10_000_000 else { throw RuntimeError(tooLargeMessage) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent(fileName)
        try content.write(to: url, atomically: true, encoding: .utf8)
        DispatchQueue.main.async {
          self.temporaryURL = url
          guard let presenter = self.presenter() else {
            result.reject(error: RuntimeError("No hay una ventana disponible."))
            self.finish()
            return
          }
          self.exportResult = result
          let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
          picker.delegate = self
          presenter.present(picker, animated: true)
        }
      } catch {
        try? FileManager.default.removeItem(at: directory)
        result.reject(error: error)
        DispatchQueue.main.async { self.finish() }
      }
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    importResult?.resolve(result: "")
    exportResult?.resolve(result: false)
    finish()
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    if let result = exportResult { result.resolve(result: !urls.isEmpty); finish(); return }
    guard let result = importResult else { finish(); return }
    guard let url = urls.first else { result.resolve(result: ""); finish(); return }
    importResult = nil
    DispatchQueue.global(qos: .userInitiated).async {
      let accessible = url.startAccessingSecurityScopedResource()
      defer { if accessible { url.stopAccessingSecurityScopedResource() } }
      do {
        let limit = 10_000_000
        let values = try url.resourceValues(forKeys: [.fileSizeKey])
        guard (values.fileSize ?? 0) <= limit else { throw RuntimeError("El archivo supera el límite de 10 MB.") }
        guard let stream = InputStream(url: url) else { throw RuntimeError("No se pudo abrir el archivo.") }
        stream.open()
        defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 8192)
        while true {
          let count = stream.read(&buffer, maxLength: buffer.count)
          if count < 0 {
            if let error = stream.streamError { throw error }
            throw RuntimeError("No se pudo leer el archivo.")
          }
          if count == 0 { break }
          guard data.count + count <= limit else { throw RuntimeError("El archivo supera el límite de 10 MB.") }
          data.append(contentsOf: buffer.prefix(count))
        }
        guard !data.isEmpty else { throw RuntimeError("El archivo de respaldo está vacío.") }
        guard let text = String(data: data, encoding: .utf8) else { throw RuntimeError("El archivo no contiene texto UTF-8 válido.") }
        result.resolve(result: text)
      } catch { result.reject(error: error) }
      DispatchQueue.main.async { self.finish() }
    }
  }

  private func finish() {
    if let url = temporaryURL { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
    temporaryURL = nil
    importResult = nil
    exportResult = nil
    onFinish()
    keepAlive = nil
  }
}
