internal import Foundation
internal import UIKit
internal import VisionKit
internal import PhotosUI
internal import NitroModules

/// Presents the three native intake UIs and converts their images into stored
/// pages. One coordinator handles one request at a time.
final class ReceiptScannerCoordinator: NSObject {
  private let store = ReceiptImageStore()
  private let pocketQrStore = PocketQrStore()
  private let workQueue = DispatchQueue(
    label: "com.sanquincena.receipts.save",
    qos: .userInitiated
  )
  private var promise: (any Promise<ScanSession>)?
  private var pocketQrPromise: (any Promise<Variant_NullType_String>)?
  private var vehicleDocumentPromise: (any Promise<Variant_NullType_String>)?
  private var keepAlive: ReceiptScannerCoordinator?
  private var finished = false
  private var pendingPageLimit = 20
  private let onFinish: () -> Void

  init(onFinish: @escaping () -> Void) {
    self.onFinish = onFinish
  }

  func scanDocument(maxPages: Int, result: any Promise<ScanSession>) {
    pendingPageLimit = max(1, min(20, maxPages))
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }
    keepAlive = self
    promise = result
    let scanner = VNDocumentCameraViewController()
    scanner.delegate = self
    presenter.present(scanner, animated: true)
  }

  func scanVehicleDocument(result: any Promise<Variant_NullType_String>) {
    pendingPageLimit = 1
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }
    keepAlive = self
    vehicleDocumentPromise = result
    let scanner = VNDocumentCameraViewController()
    scanner.delegate = self
    presenter.present(scanner, animated: true)
  }

  func pickImages(maxImages: Int, result: any Promise<ScanSession>) {
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }

    var configuration = PHPickerConfiguration()
    configuration.filter = .images
    configuration.selectionLimit = max(1, maxImages)
    configuration.preferredAssetRepresentationMode = .current
    let picker = PHPickerViewController(configuration: configuration)
    picker.delegate = self

    keepAlive = self
    promise = result
    presenter.present(picker, animated: true)
  }

  func pickPocketQrImage(result: any Promise<Variant_NullType_String>) {
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }

    var configuration = PHPickerConfiguration()
    configuration.filter = .images
    configuration.selectionLimit = 1
    configuration.preferredAssetRepresentationMode = .current
    let picker = PHPickerViewController(configuration: configuration)
    picker.delegate = self

    keepAlive = self
    pocketQrPromise = result
    presenter.present(picker, animated: true)
  }

  func takePhoto(result: any Promise<ScanSession>) {
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
      result.reject(error: RuntimeError("La cámara no está disponible en este dispositivo."))
      onFinish()
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }

    let picker = UIImagePickerController()
    picker.sourceType = .camera
    picker.allowsEditing = false
    picker.delegate = self

    keepAlive = self
    promise = result
    presenter.present(picker, animated: true)
  }

  func takeVehicleDocumentPhoto(result: any Promise<Variant_NullType_String>) {
    guard promise == nil, pocketQrPromise == nil, vehicleDocumentPromise == nil else {
      result.reject(error: RuntimeError("Ya hay un selector abierto."))
      return
    }
    guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
      result.reject(error: RuntimeError("La cámara no está disponible en este dispositivo."))
      onFinish()
      return
    }
    guard let presenter = presenter() else {
      result.reject(error: RuntimeError("No hay una ventana disponible."))
      onFinish()
      return
    }

    let picker = UIImagePickerController()
    picker.sourceType = .camera
    picker.allowsEditing = false
    picker.delegate = self

    keepAlive = self
    vehicleDocumentPromise = result
    presenter.present(picker, animated: true)
  }

  private func presenter() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let window = scenes
      .first(where: { $0.activationState == .foregroundActive })?
      .windows.first(where: { $0.isKeyWindow })
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController {
      controller = presented
    }
    return controller
  }

  private func persist(images: [UIImage], source: String) {
    workQueue.async { [weak self] in
      guard let self else { return }
      var pages: [ScanPage] = []
      do {
        for image in images {
          pages.append(try self.store.save(image: image))
        }
        DispatchQueue.main.async {
          self.finish(
            session: ScanSession(
              cancelled: pages.isEmpty,
              source: source,
              pages: pages
            )
          )
        }
      } catch {
        for page in pages {
          _ = try? self.store.delete(fileName: page.fileName)
        }
        DispatchQueue.main.async { self.fail(error) }
      }
    }
  }

  private func persistPocketQr(image: UIImage) {
    workQueue.async { [weak self] in
      guard let self else { return }
      do {
        let fileName = try self.pocketQrStore.save(image: image)
        DispatchQueue.main.async { self.finishPocketQr(fileName: fileName) }
      } catch {
        DispatchQueue.main.async { self.failPocketQr(error) }
      }
    }
  }

  private func finishPocketQr(fileName: String?) {
    guard !finished else { return }
    finished = true
    let pending = pocketQrPromise
    pocketQrPromise = nil
    if let fileName {
      pending?.resolve(result: .second(fileName))
    } else {
      pending?.resolve(result: .first(NullType()))
    }
    onFinish()
    keepAlive = nil
  }

  private func failPocketQr(_ error: Error) {
    guard !finished else { return }
    finished = true
    let pending = pocketQrPromise
    pocketQrPromise = nil
    pending?.reject(error: error)
    onFinish()
    keepAlive = nil
  }

  private func persistVehicleDocument(image: UIImage) {
    workQueue.async { [weak self] in
      guard let self else { return }
      do {
        let fileName = try self.pocketQrStore.save(image: image)
        DispatchQueue.main.async { self.finishVehicleDocument(fileName: fileName) }
      } catch {
        DispatchQueue.main.async { self.failVehicleDocument(error) }
      }
    }
  }

  private func finishVehicleDocument(fileName: String?) {
    guard !finished else { return }
    finished = true
    let pending = vehicleDocumentPromise
    vehicleDocumentPromise = nil
    if let fileName {
      pending?.resolve(result: .second(fileName))
    } else {
      pending?.resolve(result: .first(NullType()))
    }
    onFinish()
    keepAlive = nil
  }

  private func failVehicleDocument(_ error: Error) {
    guard !finished else { return }
    finished = true
    let pending = vehicleDocumentPromise
    vehicleDocumentPromise = nil
    pending?.reject(error: error)
    onFinish()
    keepAlive = nil
  }

  private func finish(cancelled source: String) {
    finish(session: ScanSession(cancelled: true, source: source, pages: []))
  }

  private func finish(session: ScanSession) {
    guard !finished else { return }
    finished = true
    let pending = promise
    promise = nil
    pending?.resolve(result: session)
    onFinish()
    keepAlive = nil
  }

  private func fail(_ error: Error) {
    guard !finished else { return }
    finished = true
    let pending = promise
    promise = nil
    pending?.reject(error: error)
    onFinish()
    keepAlive = nil
  }
}

extension ReceiptScannerCoordinator: VNDocumentCameraViewControllerDelegate {
  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFinishWith scan: VNDocumentCameraScan
  ) {
    controller.dismiss(animated: true)
    if vehicleDocumentPromise != nil {
      // Vehicle documents store a single page in PocketQr, never receipts.
      if scan.pageCount > 0 {
        persistVehicleDocument(image: scan.imageOfPage(at: 0))
      } else {
        finishVehicleDocument(fileName: nil)
      }
      return
    }
    let pageCount = min(scan.pageCount, pendingPageLimit)
    let images = (0..<pageCount).map { scan.imageOfPage(at: $0) }
    if images.isEmpty {
      finish(cancelled: "document_scanner")
      return
    }
    persist(images: images, source: "document_scanner")
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    controller.dismiss(animated: true)
    if vehicleDocumentPromise != nil {
      finishVehicleDocument(fileName: nil)
      return
    }
    finish(cancelled: "document_scanner")
  }

  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFailWithError error: Error
  ) {
    controller.dismiss(animated: true)
    if vehicleDocumentPromise != nil {
      failVehicleDocument(error)
      return
    }
    fail(error)
  }
}

extension ReceiptScannerCoordinator: PHPickerViewControllerDelegate {
  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    if pocketQrPromise != nil {
      guard let first = results.first else {
        finishPocketQr(fileName: nil)
        return
      }
      let loaded = LoadedImages(count: 1)
      let group = DispatchGroup()
      group.enter()
      first.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in
        if let image = object as? UIImage {
          loaded.set(image, at: 0)
        }
        group.leave()
      }
      group.notify(queue: .main) { [weak self] in
        guard let self else { return }
        if let image = loaded.images.first {
          self.persistPocketQr(image: image)
        } else {
          // The user picked something, but it could not be read as an image:
          // report it instead of looking like a silent cancellation.
          self.failPocketQr(RuntimeError("No se pudo leer la imagen seleccionada."))
        }
      }
      return
    }
    guard !results.isEmpty else {
      finish(cancelled: "photo_picker")
      return
    }

    let loaded = LoadedImages(count: results.count)
    let group = DispatchGroup()
    for (index, result) in results.enumerated() {
      group.enter()
      result.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in
        if let image = object as? UIImage {
          loaded.set(image, at: index)
        }
        group.leave()
      }
    }

    group.notify(queue: .main) { [weak self] in
      guard let self else { return }
      let images = loaded.images
      if images.isEmpty {
        self.finish(cancelled: "photo_picker")
      } else {
        self.persist(images: images, source: "photo_picker")
      }
    }
  }
}

extension ReceiptScannerCoordinator: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  func imagePickerController(
    _ picker: UIImagePickerController,
    didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
  ) {
    picker.dismiss(animated: true)
    if vehicleDocumentPromise != nil {
      guard
        let image =
          (info[.editedImage] as? UIImage) ?? (info[.originalImage] as? UIImage)
      else {
        finishVehicleDocument(fileName: nil)
        return
      }
      persistVehicleDocument(image: image)
      return
    }
    guard
      let image =
        (info[.editedImage] as? UIImage) ?? (info[.originalImage] as? UIImage)
    else {
      finish(cancelled: "camera")
      return
    }
    persist(images: [image], source: "camera")
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true)
    if vehicleDocumentPromise != nil {
      finishVehicleDocument(fileName: nil)
      return
    }
    finish(cancelled: "camera")
  }
}

/// Order-preserving, thread-safe holder for PHPicker's asynchronous loads.
private final class LoadedImages: @unchecked Sendable {
  private let lock = NSLock()
  private var values: [UIImage?]

  init(count: Int) {
    values = Array(repeating: nil, count: max(0, count))
  }

  func set(_ image: UIImage, at index: Int) {
    lock.lock()
    if values.indices.contains(index) {
      values[index] = image
    }
    lock.unlock()
  }

  var images: [UIImage] {
    lock.lock()
    defer { lock.unlock() }
    return values.compactMap { $0 }
  }
}