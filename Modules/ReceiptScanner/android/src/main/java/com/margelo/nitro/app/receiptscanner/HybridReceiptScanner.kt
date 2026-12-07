package com.margelo.nitro.app.receiptscanner

import android.app.ActivityManager
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors

class HybridReceiptScanner : HybridReceiptScannerSpec() {
  companion object : HybridReceiptScannerSpec.Companion {
    private const val TAG = "ReceiptScanner"
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var sessionActive = false

  override fun constructor() = HybridReceiptScanner()
  }

  override fun isDocumentScannerSupported(): Boolean {
    val activity = AndroidHost.activity ?: return false
    return try {
      val availability = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity)
      val manager = activity.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      availability == ConnectionResult.SUCCESS && manager?.isLowRamDevice == false
    } catch (_: Throwable) {
      false
    }
  }

  override fun scanDocument(maxPages: Double): Promise<ScanSession> {
    val promise = Promise<ScanSession>()
    startSession(
      promise = promise,
      mode = ReceiptScannerFragment.MODE_SCANNER,
      source = "document_scanner",
      limit = maxPages.toInt().coerceIn(1, 20),
    )
    return promise
  }

  override fun pickImages(maxImages: Double): Promise<ScanSession> {
    val promise = Promise<ScanSession>()
    startSession(
      promise = promise,
      mode = ReceiptScannerFragment.MODE_PICKER,
      source = "photo_picker",
      limit = maxImages.toInt().coerceIn(1, 20),
    )
    return promise
  }

  override fun takePhoto(): Promise<ScanSession> {
    val promise = Promise<ScanSession>()
    startSession(
      promise = promise,
      mode = ReceiptScannerFragment.MODE_CAMERA,
      source = "camera",
      limit = 1,
    )
    return promise
  }

  override fun readClipboardImage(): Promise<ScanSession> {
    val promise = Promise<ScanSession>()
    main.post {
      try {
        val activity =
          AndroidHost.activity ?: throw IllegalStateException("No hay una ventana disponible.")
        val clipboard =
          activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = clipboard?.primaryClip
        val uri =
          clip?.takeIf { it.itemCount > 0 }?.let { data ->
            val item = data.getItemAt(0)
            item.uri ?: item.intent?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
          }

        if (uri == null) {
          promise.resolve(ScanSession(cancelled = true, source = "clipboard", pages = emptyArray()))
          return@post
        }

        io.execute {
          try {
            val page = store().save(uri)
            promise.resolve(
              ScanSession(cancelled = false, source = "clipboard", pages = arrayOf(page)),
            )
          } catch (error: Throwable) {
            promise.reject(error)
          }
        }
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun isShareTargetSupported(): Boolean = true

  override fun takeSharedImages(): Promise<SharedImagesResult> {
    val promise = Promise<SharedImagesResult>()
    val context =
      try {
        AndroidHost.context
      } catch (error: Throwable) {
        promise.reject(error)
        return promise
      }
    ReceiptShareBridge.takeSharedImages(context) { result ->
      result.fold(
        onSuccess = { promise.resolve(it) },
        onFailure = { promise.reject(it) },
      )
    }
    return promise
  }

  override fun setOnSharedImagesAvailable(callback: Callback<() -> Unit>) {
    ReceiptShareBridge.addCallback(callback)
  }

  override fun clearOnSharedImagesAvailable() {
    ReceiptShareBridge.clearCallbacks()
  }

  override fun recognize(fileName: String): Promise<OcrResult> {
    val promise = Promise<OcrResult>()
    io.execute {
      try {
        promise.resolve(ReceiptOcr.recognize(store().fileFor(fileName)))
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun absolutePath(fileName: String): String = store().absolutePath(fileName)

  override fun deleteFile(fileName: String): Promise<Boolean> {
    val promise = Promise<Boolean>()
    io.execute {
      try {
        promise.resolve(store().delete(fileName))
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun clearFiles(): Promise<Boolean> {
    val promise = Promise<Boolean>()
    io.execute {
      try {
        store().clear()
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  override fun pruneFiles(maxAgeDays: Double): Promise<Double> {
    return pruneFilesKeeping(maxAgeDays, emptyArray())
  }

  override fun pruneFilesKeeping(
    maxAgeDays: Double,
    keepFileNames: Array<String>,
  ): Promise<Double> {
    val promise = Promise<Double>()
    io.execute {
      try {
        promise.resolve(
          store()
            .prune(
              maxAgeDays.toInt().coerceIn(1, 3650),
              keepFileNames.toSet(),
            )
            .toDouble(),
        )
      } catch (error: Throwable) {
        promise.reject(error)
      }
    }
    return promise
  }

  private fun startSession(
    promise: Promise<ScanSession>,
    mode: String,
    source: String,
    limit: Int,
  ) {
    if (sessionActive) {
      promise.reject(IllegalStateException("Ya hay un selector abierto."))
      return
    }
    sessionActive = true
    main.post {
      try {
        val activity = AndroidHost.activity
        val fragment = ReceiptScannerFragment.newInstance(mode, limit)
        fragment.begin(
          onUris = { uris -> io.execute { completeSession(promise, source, uris) } },
          onError = { error ->
            sessionActive = false
            promise.reject(error)
          },
        )
        activity.supportFragmentManager.beginTransaction().add(fragment, TAG).commitNow()
        fragment.launch()
      } catch (error: Throwable) {
        sessionActive = false
        promise.reject(error)
      }
    }
  }

  private fun completeSession(
    promise: Promise<ScanSession>,
    source: String,
    uris: List<android.net.Uri>,
  ) {
    try {
      if (uris.isEmpty()) {
        promise.resolve(ScanSession(cancelled = true, source = source, pages = emptyArray()))
        return
      }
      val imageStore = store()
      val pages = mutableListOf<ScanPage>()
      try {
        for (uri in uris) pages.add(imageStore.save(uri))
      } catch (error: Throwable) {
        // Do not leave the pages saved before the failure orphaned.
        for (page in pages) imageStore.delete(page.fileName)
        throw error
      }
      promise.resolve(
        ScanSession(cancelled = false, source = source, pages = pages.toTypedArray()),
      )
    } catch (error: Throwable) {
      promise.reject(error)
    } finally {
      sessionActive = false
    }
  }

  private fun store(): ReceiptImageStore {
    val context =
      AndroidHost.activity?.applicationContext
        ?: throw IllegalStateException("No hay una ventana disponible.")
    return ReceiptImageStore(context)
  }
}