internal import CryptoKit
internal import Foundation
internal import NitroModules
#if canImport(UIKit)
internal import UIKit
#endif

/**
 * On-device assistant model bridge for iOS.
 *
 * The GGUF download/import/delete pipeline already follows the same contract
 * (paths, progress events, error codes and atomic installs) as the Android
 * implementation. iOS does not link llama.cpp yet, so once the model is
 * installed `warmup`/`infer` report `ios_llama_not_linked` (and
 * `model_not_installed` before that); linking llama.xcframework later only
 * requires replacing those two engine stubs.
 */
final class HybridLocalAssistantModel: HybridLocalAssistantModelSpec {
  private static let modelFileName = "sanquincena-gemma3-270m-v2-q8_0.gguf"
  private static let partialFileName = "model.gguf.part"
  private static let importFileName = "sanquincena-gemma3-270m-v2-q8_0.gguf.import.tmp"
  private static let directoryName = "local-model"
  private static let contextSize = 512

  private let fileManager = FileManager.default
  private let workQueue = DispatchQueue(
    label: "com.sanquincena.localmodel.work",
    qos: .utility
  )
  private let stateLock = NSLock()
  private var activeDownload: ModelDownloadSession?
  private var onDownloadProgress: (any Callback<(LocalModelDownloadProgress), Void>)?
  private var isImporting = false
  private var loaded = false
  private var prefixCached = false
  #if canImport(UIKit)
  private var memoryWarningObserver: NSObjectProtocol?
  private var backgroundObserver: NSObjectProtocol?
  #endif

  override init() throws {
    try super.init()
    #if canImport(UIKit)
    let center = NotificationCenter.default
    memoryWarningObserver = center.addObserver(
      forName: UIApplication.didReceiveMemoryWarningNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.unload()
    }
    backgroundObserver = center.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.unload()
    }
    #endif
  }

  deinit {
    #if canImport(UIKit)
    let center = NotificationCenter.default
    if let memoryWarningObserver {
      center.removeObserver(memoryWarningObserver)
    }
    if let backgroundObserver {
      center.removeObserver(backgroundObserver)
    }
    #endif
  }

  // MARK: - Device profile

  func getDeviceProfile() throws -> LocalModelDeviceProfile {
    let totalRamMb = Double(ProcessInfo.processInfo.physicalMemory) / 1024 / 1024
    let cpuCores = ProcessInfo.processInfo.activeProcessorCount
    let recommendedThreads = min(4, max(2, cpuCores / 2))
    let hasEnoughRam = totalRamMb >= 3072
    // iOS inference requires linking llama.xcframework; gate supported=false
    // until linked so users are not prompted to download 279 MB prematurely.
    let supported = false
    let reason = hasEnoughRam
      ? "Motor iOS pendiente de enlazar llama.xcframework."
      : "RAM insuficiente: se requieren al menos 3072 MB."
    return LocalModelDeviceProfile(
      totalRamMb: totalRamMb,
      // iOS does not expose a stable per-app free-memory budget, so report the
      // device total and let the 3 GB gate and getModelStatus() drive the UI.
      availableRamMb: totalRamMb,
      cpuCores: Double(cpuCores),
      recommendedThreads: Double(recommendedThreads),
      supported: supported,
      reason: reason
    )
  }

  func getModelStatus() throws -> LocalModelStatus {
    let sizeBytes = LocalModelFiles.fileSize(modelURL, fileManager: fileManager)
    stateLock.lock()
    let isLoaded = loaded
    let isPrefixCached = prefixCached
    stateLock.unlock()
    return LocalModelStatus(
      installed: sizeBytes > 0,
      loaded: isLoaded,
      modelFileName: Self.modelFileName,
      sizeBytes: Double(sizeBytes),
      activeThreads: isLoaded
        ? Double(Self.recommendedThreadCount(for: ProcessInfo.processInfo.activeProcessorCount))
        : 0,
      contextSize: isLoaded ? Double(Self.contextSize) : 0,
      prefixCached: isLoaded && isPrefixCached
    )
  }

  // MARK: - Download / install

  func downloadModel(url: String, expectedSha256: String) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    let trimmedURL = url.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedURL.isEmpty else {
      promise.reject(error: RuntimeError("download_url_empty"))
      return promise
    }
    guard let remoteURL = URL(string: trimmedURL) else {
      promise.reject(error: RuntimeError("invalid_url"))
      return promise
    }
    guard
      let scheme = remoteURL.scheme?.lowercased(),
      scheme == "https" || scheme == "http"
    else {
      promise.reject(error: RuntimeError("unsupported_protocol"))
      return promise
    }

    do {
      try LocalModelFiles.ensureDirectory(modelDirectory, fileManager: fileManager)
    } catch {
      promise.reject(error: RuntimeError("model_directory_unavailable"))
      return promise
    }

    let expectedHash = expectedSha256
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .lowercased()
    stateLock.lock()
    guard activeDownload == nil, !isImporting else {
      stateLock.unlock()
      promise.reject(error: RuntimeError("download_already_in_progress"))
      return promise
    }
    let download = ModelDownloadSession(
      partialURL: partialURL,
      destinationURL: modelURL,
      expectedSha256: expectedHash,
      fileManager: fileManager,
      onProgress: { [weak self] progress in
        self?.emitProgress(progress)
      },
      onFinish: { outcome in
        // Strong self on purpose: settling the JS promise must not depend on
        // the module still being alive. finishDownload drops the session,
        // which breaks this cycle.
        self.finishDownload(outcome, promise: promise)
      }
    )
    activeDownload = download
    stateLock.unlock()

    download.start(url: remoteURL)
    return promise
  }

  func cancelDownload() throws {
    stateLock.lock()
    let download = activeDownload
    stateLock.unlock()
    if let download {
      download.cancel()
      return
    }
    // No transfer running on this instance: still drop a stale .part left by
    // an interrupted previous attempt, like the Android implementation.
    let partialURL = self.partialURL
    workQueue.async {
      try? self.fileManager.removeItem(at: partialURL)
    }
  }

  func setOnDownloadProgress(
    callback: any Callback<(LocalModelDownloadProgress), Void>
  ) throws {
    stateLock.lock()
    onDownloadProgress = callback
    stateLock.unlock()
  }

  func clearOnDownloadProgress() throws {
    stateLock.lock()
    onDownloadProgress = nil
    stateLock.unlock()
  }

  func importLocalModelFile(sourcePath: String) throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    let trimmedPath = sourcePath.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmedPath.isEmpty else {
      promise.reject(error: RuntimeError("local_model_not_found"))
      return promise
    }

    stateLock.lock()
    guard !isImporting, activeDownload == nil else {
      stateLock.unlock()
      promise.reject(error: RuntimeError("download_already_in_progress"))
      return promise
    }
    isImporting = true
    stateLock.unlock()

    let sourceURL = URL(fileURLWithPath: trimmedPath)
    let temporaryURL = importURL
    let destinationURL = modelURL
    workQueue.async {
      defer {
        self.stateLock.lock()
        self.isImporting = false
        self.stateLock.unlock()
      }
      do {
        if sourceURL.standardizedFileURL == destinationURL.standardizedFileURL {
          promise.resolve(result: true)
          return
        }
        var isDirectory: ObjCBool = false
        guard
          self.fileManager.fileExists(atPath: sourceURL.path, isDirectory: &isDirectory),
          !isDirectory.boolValue
        else {
          throw RuntimeError("local_model_not_found")
        }
        try LocalModelFiles.ensureDirectory(self.modelDirectory, fileManager: self.fileManager)
        if sourceURL.standardizedFileURL != temporaryURL.standardizedFileURL {
          if self.fileManager.fileExists(atPath: temporaryURL.path) {
            try self.fileManager.removeItem(at: temporaryURL)
          }
          try self.fileManager.copyItem(at: sourceURL, to: temporaryURL)
        }
        guard LocalModelFiles.fileSize(temporaryURL, fileManager: self.fileManager) > 0 else {
          throw RuntimeError("local_model_empty")
        }
        do {
          try LocalModelFiles.install(
            partialURL: temporaryURL,
            destinationURL: destinationURL,
            fileManager: self.fileManager
          )
        } catch {
          throw RuntimeError("model_rename_failed")
        }
        promise.resolve(result: true)
      } catch {
        try? self.fileManager.removeItem(at: temporaryURL)
        promise.reject(error: error)
      }
    }
    return promise
  }

  func deleteModel() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    unload()
    stateLock.lock()
    let download = activeDownload
    stateLock.unlock()
    download?.cancel()

    let files = [modelURL, partialURL, importURL]
    workQueue.async {
      for url in files where self.fileManager.fileExists(atPath: url.path) {
        do {
          try self.fileManager.removeItem(at: url)
        } catch {
          promise.reject(error: RuntimeError("model_delete_failed"))
          return
        }
      }
      promise.resolve(result: true)
    }
    return promise
  }

  // MARK: - Inference (llama.cpp not linked on iOS yet)

  func warmup(systemPrompt: String) throws -> any Promise<Bool> {
    // Once llama.xcframework is linked this becomes the real lazy load with
    // mmap, n_ctx=512, KV q8_0, flash_attn and prefix prefill. Until then the
    // engine is unavailable, so warmup reports false for both states.
    let promise = Promise_bool.pending()
    promise.resolve(result: false)
    return promise
  }

  func unload() {
    stateLock.lock()
    loaded = false
    prefixCached = false
    stateLock.unlock()
  }

  func infer(
    systemPrompt: String,
    userPrompt: String,
    maxTokens: Double
  ) throws -> any Promise<LocalInferenceResult> {
    // Keep the structured contract even though the engine cannot run yet:
    // callers get a failure result instead of a rejected promise.
    let installed = LocalModelFiles.fileSize(modelURL, fileManager: fileManager) > 0
    let promise = Promise___LocalAssistantModel__LocalInferenceResult.pending()
    promise.resolve(
      result: LocalInferenceResult(
        ok: false,
        json: "",
        durationMs: 0,
        prefillMs: 0,
        decodeMs: 0,
        tokensGenerated: 0,
        prefixCacheHit: false,
        error: installed ? "ios_llama_not_linked" : "model_not_installed"
      )
    )
    return promise
  }

  // MARK: - Paths and helpers

  private var modelDirectory: URL {
    let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    return base.appendingPathComponent(Self.directoryName, isDirectory: true)
  }

  private var modelURL: URL {
    modelDirectory.appendingPathComponent(Self.modelFileName, isDirectory: false)
  }

  private var partialURL: URL {
    modelDirectory.appendingPathComponent(Self.partialFileName, isDirectory: false)
  }

  private var importURL: URL {
    modelDirectory.appendingPathComponent(Self.importFileName, isDirectory: false)
  }

  private static func recommendedThreadCount(for cores: Int) -> Int {
    min(4, max(2, cores / 2))
  }

  private func emitProgress(_ progress: LocalModelDownloadProgress) {
    stateLock.lock()
    let callback = onDownloadProgress
    stateLock.unlock()
    // callAndForget schedules the JS callback on its own dispatcher, so
    // progress events are safe to emit from the download delegate queue.
    callback?.callAndForget(progress)
  }

  private func finishDownload(_ outcome: ModelDownloadOutcome, promise: any Promise<Bool>) {
    stateLock.lock()
    activeDownload = nil
    stateLock.unlock()
    switch outcome {
    case .success:
      promise.resolve(result: true)
    case .cancelled:
      promise.reject(error: RuntimeError("download_cancelled"))
    case .failure(let error):
      promise.reject(error: error)
    }
  }
}

// MARK: - Download session

private enum ModelDownloadOutcome {
  case success
  case cancelled
  case failure(RuntimeError)
}

/**
 * Streams the GGUF file into `model.gguf.part`, hashes it with CryptoKit and
 * only then renames it to the canonical `.gguf` name. Hashing runs before the
 * atomic move, so a corrupt or truncated download never replaces a working
 * model. Progress is coalesced to ~100 ms like the Android downloader.
 */
private final class ModelDownloadSession: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private static let progressIntervalMs: Double = 100

  private let partialURL: URL
  private let destinationURL: URL
  private let expectedSha256: String
  private let fileManager: FileManager
  private let onProgress: (LocalModelDownloadProgress) -> Void
  private let onFinish: (ModelDownloadOutcome) -> Void
  private let delegateQueue: OperationQueue
  private let lock = NSLock()

  private var session: URLSession?
  private var task: URLSessionDataTask?
  private var handle: FileHandle?
  private var expectedBytes: Int64 = -1
  private var receivedBytes: Int64 = 0
  private var lastEmitMs: Double = 0
  private var cancelled = false
  private var finished = false

  init(
    partialURL: URL,
    destinationURL: URL,
    expectedSha256: String,
    fileManager: FileManager,
    onProgress: @escaping (LocalModelDownloadProgress) -> Void,
    onFinish: @escaping (ModelDownloadOutcome) -> Void
  ) {
    self.partialURL = partialURL
    self.destinationURL = destinationURL
    self.expectedSha256 = expectedSha256
    self.fileManager = fileManager
    self.onProgress = onProgress
    self.onFinish = onFinish
    self.delegateQueue = OperationQueue()
    super.init()
    delegateQueue.name = "com.sanquincena.localmodel.download"
    delegateQueue.qualityOfService = .utility
    delegateQueue.maxConcurrentOperationCount = 1
  }

  func start(url: URL) {
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    request.timeoutInterval = 60
    request.setValue("application/octet-stream", forHTTPHeaderField: "Accept")
    // Keep Content-Length meaningful: URLSession transparently decompresses
    // gzip/brotli responses, which would break the size check below.
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")

    let configuration = URLSessionConfiguration.default
    configuration.waitsForConnectivity = true
    configuration.timeoutIntervalForRequest = 60
    configuration.timeoutIntervalForResource = 60 * 60

    let session = URLSession(
      configuration: configuration,
      delegate: self,
      delegateQueue: delegateQueue
    )
    lock.lock()
    self.session = session
    let task = session.dataTask(with: request)
    self.task = task
    lock.unlock()
    task.resume()
  }

  func cancel() {
    lock.lock()
    guard !finished else {
      lock.unlock()
      return
    }
    cancelled = true
    let task = self.task
    lock.unlock()
    task?.cancel()
  }

  // MARK: URLSessionDataDelegate

  func urlSession(
    _ session: URLSession,
    dataTask: URLSessionDataTask,
    didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    if isFinished || isCancelled {
      completionHandler(.cancel)
      finish(.cancelled)
      return
    }
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      completionHandler(.cancel)
      finish(.failure(RuntimeError("http_\(http.statusCode)")))
      return
    }
    do {
      if fileManager.fileExists(atPath: partialURL.path) {
        try fileManager.removeItem(at: partialURL)
      }
      _ = fileManager.createFile(atPath: partialURL.path, contents: nil)
      handle = try FileHandle(forWritingTo: partialURL)
      receivedBytes = 0
      expectedBytes = response.expectedContentLength
      if expectedBytes > 0 {
        emitProgress(force: true)
      }
      completionHandler(.allow)
    } catch {
      completionHandler(.cancel)
      finish(.failure(RuntimeError("download_write_failed")))
    }
  }

  func urlSession(
    _ session: URLSession,
    dataTask: URLSessionDataTask,
    didReceive data: Data
  ) {
    if isFinished {
      return
    }
    guard let handle else { return }
    do {
      try handle.write(contentsOf: data)
      receivedBytes += Int64(data.count)
      emitProgress()
    } catch {
      finish(.failure(RuntimeError("download_write_failed")))
    }
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    didCompleteWithError error: Error?
  ) {
    if isFinished {
      return
    }
    if let error {
      if isCancelled || (error as? URLError)?.code == .cancelled {
        finish(.cancelled)
      } else {
        finish(.failure(RuntimeError(error.localizedDescription)))
      }
      return
    }
    finalizeDownload()
  }

  // MARK: Private

  private var isFinished: Bool {
    lock.lock()
    defer { lock.unlock() }
    return finished
  }

  private var isCancelled: Bool {
    lock.lock()
    defer { lock.unlock() }
    return cancelled
  }

  private var progressEvent: LocalModelDownloadProgress {
    let total = expectedBytes
    return LocalModelDownloadProgress(
      bytesDownloaded: Double(receivedBytes),
      totalBytes: Double(total),
      progress: total > 0 ? min(1, max(0, Double(receivedBytes) / Double(total))) : -1
    )
  }

  private func emitProgress(force: Bool = false) {
    let nowMs = ProcessInfo.processInfo.systemUptime * 1000
    if !force, nowMs - lastEmitMs < Self.progressIntervalMs {
      return
    }
    lastEmitMs = nowMs
    onProgress(progressEvent)
  }

  private func closeHandle() {
    let handle = self.handle
    self.handle = nil
    try? handle?.close()
  }

  private func finalizeDownload() {
    closeHandle()
    do {
      if isCancelled {
        finish(.cancelled)
        return
      }
      let size = LocalModelFiles.fileSize(partialURL, fileManager: fileManager)
      guard size > 0 else {
        throw RuntimeError("download_size_mismatch")
      }
      if expectedBytes > 0, size != expectedBytes {
        throw RuntimeError("download_size_mismatch")
      }
      if !expectedSha256.isEmpty {
        let actual = try LocalModelFiles.sha256Hex(of: partialURL)
        guard actual == expectedSha256 else {
          throw RuntimeError("sha256_mismatch")
        }
      }
      if isCancelled {
        finish(.cancelled)
        return
      }
      do {
        try LocalModelFiles.install(
          partialURL: partialURL,
          destinationURL: destinationURL,
          fileManager: fileManager
        )
      } catch {
        throw RuntimeError("model_rename_failed")
      }
      emitProgress(force: true)
      finish(.success)
    } catch {
      finish(.failure(error as? RuntimeError ?? RuntimeError(error.localizedDescription)))
    }
  }

  private func finish(_ outcome: ModelDownloadOutcome) {
    closeHandle()
    lock.lock()
    if finished {
      lock.unlock()
      return
    }
    finished = true
    let session = self.session
    self.session = nil
    self.task = nil
    lock.unlock()

    session?.invalidateAndCancel()
    switch outcome {
    case .cancelled, .failure:
      try? fileManager.removeItem(at: partialURL)
    case .success:
      break
    }
    onFinish(outcome)
  }
}

// MARK: - File helpers

private enum LocalModelFiles {
  static func ensureDirectory(_ directory: URL, fileManager: FileManager) throws {
    try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
    excludeFromBackup(directory)
  }

  static func install(partialURL: URL, destinationURL: URL, fileManager: FileManager) throws {
    if fileManager.fileExists(atPath: destinationURL.path) {
      try fileManager.removeItem(at: destinationURL)
    }
    // Same-volume move: an atomic rename, so readers never see a half file.
    try fileManager.moveItem(at: partialURL, to: destinationURL)
    excludeFromBackup(destinationURL)
  }

  static func fileSize(_ url: URL, fileManager: FileManager) -> Int64 {
    guard
      fileManager.fileExists(atPath: url.path),
      let attributes = try? fileManager.attributesOfItem(atPath: url.path)
    else {
      return 0
    }
    return (attributes[.size] as? NSNumber)?.int64Value ?? 0
  }

  static func sha256Hex(of url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while true {
      let chunk = try handle.read(upToCount: 1 << 20) ?? Data()
      if chunk.isEmpty {
        break
      }
      hasher.update(data: chunk)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }

  static func excludeFromBackup(_ url: URL) {
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    var mutableURL = url
    try? mutableURL.setResourceValues(values)
  }
}
