internal import NitroModules
internal import Foundation
internal import UIKit

final class HybridBackupFiles: HybridBackupFilesSpec {
  private var picker: BackupPickerCoordinator?

  func importJson() throws -> any Promise<String> {
    let result = Promise_swift__String.pending()
    DispatchQueue.main.async {
      guard self.picker == nil else { result.reject(error: RuntimeError("Ya hay un selector abierto.")); return }
      let coordinator = BackupPickerCoordinator(onFinish: { [weak self] in self?.picker = nil })
      self.picker = coordinator
      coordinator.open(result: result)
    }
    return result
  }

  func exportJson(json: String) throws -> any Promise<Bool> {
    let result = Promise_bool.pending()
    DispatchQueue.main.async {
      guard self.picker == nil else { result.reject(error: RuntimeError("Ya hay un selector abierto.")); return }
      let coordinator = BackupPickerCoordinator(onFinish: { [weak self] in self?.picker = nil })
      self.picker = coordinator
      coordinator.save(json: json, result: result)
    }
    return result
  }

  func exportCsv(csv: String, fileName: String) throws -> any Promise<Bool> {
    let result = Promise_bool.pending()
    DispatchQueue.main.async {
      guard self.picker == nil else { result.reject(error: RuntimeError("Ya hay un selector abierto.")); return }
      let coordinator = BackupPickerCoordinator(onFinish: { [weak self] in self?.picker = nil })
      self.picker = coordinator
      coordinator.saveCsv(csv, fileName: fileName, result: result)
    }
    return result
  }
}
