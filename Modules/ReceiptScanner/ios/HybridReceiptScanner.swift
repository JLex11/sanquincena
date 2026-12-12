internal import Foundation
internal import UIKit
internal import NitroModules

final class HybridReceiptScanner: HybridReceiptScannerSpec {
  private let store = ReceiptImageStore()
  private let pocketQrStore = PocketQrStore()
  private let workQueue = DispatchQueue(
    label: "com.sanquincena.receipts.work",
    qos: .userInitiated
  )
  private var coordinator: ReceiptScannerCoordinator?

  func isDocumentScannerSupported() -> Bool {
    UIImagePickerController.isSourceTypeAvailable(.camera)
  }

  func scanDocument(maxPages: Double) throws -> any Promise<ScanSession> {
    let promise = Promise___ReceiptScanner__ScanSession.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.scanDocument(maxPages: Int(maxPages), result: promise)
    }
    return promise
  }

  func pickImages(maxImages: Double) throws -> any Promise<ScanSession> {
    let promise = Promise___ReceiptScanner__ScanSession.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.pickImages(maxImages: Int(maxImages), result: promise)
    }
    return promise
  }

  func takePhoto() throws -> any Promise<ScanSession> {
    let promise = Promise___ReceiptScanner__ScanSession.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.takePhoto(result: promise)
    }
    return promise
  }

  func readClipboardImage() throws -> any Promise<ScanSession> {
    let promise = Promise___ReceiptScanner__ScanSession.pending()
    DispatchQueue.main.async {
      let pasteboard = UIPasteboard.general
      guard pasteboard.hasImages, let image = pasteboard.image else {
        promise.resolve(result: ScanSession(cancelled: true, source: "clipboard", pages: []))
        return
      }
      self.workQueue.async {
        do {
          let page = try self.store.save(image: image)
          promise.resolve(
            result: ScanSession(cancelled: false, source: "clipboard", pages: [page])
          )
        } catch {
          promise.reject(error: error)
        }
      }
    }
    return promise
  }

  func isShareTargetSupported() -> Bool {
    // The Android share target comes from a manifest intent filter; iOS has no
    // equivalent receiver yet, so JS never registers for shared images.
    false
  }

  func takeSharedImages() throws -> any Promise<SharedImagesResult> {
    let promise = Promise___ReceiptScanner__SharedImagesResult.pending()
    promise.resolve(result: SharedImagesResult(pages: [], error: "", destination: ""))
    return promise
  }

  func setOnSharedImagesAvailable(callback: any Callback<(), Void>) {
    // Nothing is ever shared into the app on iOS.
  }

  func clearOnSharedImagesAvailable() {}

  func recognize(fileName: String) throws -> any Promise<OcrResult> {
    let promise = Promise___ReceiptScanner__OcrResult.pending()
    workQueue.async {
      do {
        let url = try self.store.fileURL(for: fileName)
        promise.resolve(result: try VisionReceiptOcr.recognize(fileURL: url))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func absolutePath(fileName: String) throws -> String {
    try store.fileURL(for: fileName).path
  }

  func deleteFile(fileName: String) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    workQueue.async {
      do {
        promise.resolve(result: try self.store.delete(fileName: fileName))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func clearFiles() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    workQueue.async {
      do {
        promise.resolve(result: try self.store.clear())
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func pickPocketQrImage() throws -> any Promise<Variant_NullType_String> {
    let promise = Promise___ReceiptScanner__Variant_NullType_String_cxx.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.pickPocketQrImage(result: promise)
    }
    return promise
  }

  func scanVehicleDocument() throws -> any Promise<Variant_NullType_String> {
    let promise = Promise___ReceiptScanner__Variant_NullType_String_cxx.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.scanVehicleDocument(result: promise)
    }
    return promise
  }

  func takeVehicleDocumentPhoto() throws -> any Promise<Variant_NullType_String> {
    let promise = Promise___ReceiptScanner__Variant_NullType_String_cxx.pending()
    DispatchQueue.main.async {
      guard self.coordinator == nil else {
        promise.reject(error: RuntimeError("Ya hay un selector abierto."))
        return
      }
      let coordinator = ReceiptScannerCoordinator { [weak self] in
        self?.coordinator = nil
      }
      self.coordinator = coordinator
      coordinator.takeVehicleDocumentPhoto(result: promise)
    }
    return promise
  }

  func adoptReceiptPageAsVehicleDocument(fileName: String) throws -> any Promise<Variant_NullType_String> {
    let promise = Promise___ReceiptScanner__Variant_NullType_String_cxx.pending()
    workQueue.async {
      do {
        let url = try self.store.fileURL(for: fileName)
        guard FileManager.default.fileExists(atPath: url.path),
          let image = UIImage(contentsOfFile: url.path)
        else {
          promise.resolve(result: .first(NullType()))
          return
        }
        let adopted = try self.pocketQrStore.save(image: image)
        promise.resolve(result: .second(adopted))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func pocketQrAbsolutePath(fileName: String) throws -> String {
    try pocketQrStore.fileURL(for: fileName).path
  }

  func deletePocketQrFile(fileName: String) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    workQueue.async {
      do {
        promise.resolve(result: try self.pocketQrStore.delete(fileName: fileName))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func clearPocketQrFiles() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    workQueue.async {
      do {
        promise.resolve(result: try self.pocketQrStore.clear())
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func copyTextToClipboard(text: String) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    guard !text.isEmpty else {
      promise.resolve(result: false)
      return promise
    }
    DispatchQueue.main.async {
      UIPasteboard.general.string = text
      promise.resolve(result: true)
    }
    return promise
  }

  func pruneFiles(maxAgeDays: Double) throws -> any Promise<Double> {
    try pruneFilesKeeping(maxAgeDays: maxAgeDays, keepFileNames: [])
  }

  func pruneFilesKeeping(
    maxAgeDays: Double,
    keepFileNames: [String]
  ) throws -> any Promise<Double> {
    let promise = Promise_double.pending()
    guard maxAgeDays.isFinite else {
      promise.resolve(result: 0)
      return promise
    }
    workQueue.async {
      do {
        let removed = try self.store.prune(
          maxAgeDays: Int(maxAgeDays),
          keepFileNames: keepFileNames
        )
        promise.resolve(result: Double(removed))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }
}