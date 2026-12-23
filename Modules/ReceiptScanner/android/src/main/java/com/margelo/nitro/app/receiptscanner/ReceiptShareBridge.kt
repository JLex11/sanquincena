package com.margelo.nitro.app.receiptscanner

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * Receives images shared from other apps through the system share sheet.
 *
 * The Activity only hands the intent over; every URI is copied and normalized
 * into the receipt store on a private worker thread, so a slow cloud provider
 * never blocks the UI. Imported pages wait in a small JSON queue under
 * `filesDir/receipt-share/pending.json` until the JS runtime drains them, which
 * means a share survives a cold start, a process death or an Activity
 * recreation.
 */
object ReceiptShareBridge {
  private const val TAG = "ReceiptScanner"
  private const val DIRECTORY_NAME = "receipt-share"
  private const val PENDING_FILE_NAME = "pending.json"

  /** Most images imported from one share; the share sheet can send dozens. */
  private const val MAX_SHARED_IMAGES = 10

  /** Most pages kept in the queue across shares; extras are dropped oldest first. */
  private const val MAX_QUEUED_PAGES = 20

  private const val NOTHING_IMPORTED = "No se pudo importar la imagen compartida."

  /**
   * Serializes intake, draining and notifications, so a drain can never observe
   * a half-written queue and an intake never races another one.
   */
  private val executor = Executors.newSingleThreadExecutor()
  private val main = Handler(Looper.getMainLooper())
  private val callbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()

  fun addCallback(callback: Callback<() -> Unit>) {
    callbacks.add(callback)
  }

  fun clearCallbacks() {
    callbacks.clear()
  }

  /**
   * Imports the images of a share intent. Called from `MainActivity.onCreate`
   * and `onNewIntent`; the intent is cleared immediately so a recreated Activity
   * cannot import the same images twice.
   */
  fun handleIntent(context: Context, intent: Intent?) {
    if (intent == null) return
    val action = intent.action
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return

    val uris =
      try {
        collectUris(intent)
      } catch (error: Throwable) {
        // A malformed share must never crash the Activity that received it.
        Log.w(TAG, "No se pudo leer el contenido compartido.", error)
        emptyList()
      }
    clearIntent(intent)
    if (uris.isEmpty()) {
      Log.w(TAG, "El contenido compartido no traía imágenes.")
      return
    }

    val appContext = context.applicationContext
    val destination =
      if (intent.component?.className == "${appContext.packageName}.ShareDocumentActivity") {
        "vehicle_document"
      } else {
        ""
      }
    executor.execute {
      val pages =
        try {
          importImages(appContext, uris)
        } catch (error: Throwable) {
          Log.w(TAG, "No se pudo importar el contenido compartido.", error)
          emptyList()
        }
      val error = if (pages.isEmpty()) NOTHING_IMPORTED else ""
      persistPending(appContext, pages, error, destination)
      notifyCallbacks()
    }
  }

  /** Re-signals a queue written before JS subscribed, e.g. after a cold start. */
  fun notifyIfPending(context: Context) {
    val appContext = context.applicationContext
    executor.execute {
      val file = pendingFile(appContext)
      val directory = file.parentFile
      val hasLeftover =
        directory?.listFiles { candidate -> candidate.name.startsWith("draining-") }?.isNotEmpty() == true
      if (!file.isFile && !hasLeftover) return@execute
      notifyCallbacks()
    }
  }

  /**
   * Drains the queue and reports the pages already normalized into the receipt
   * store. Resolution always happens on the UI thread.
   */
  fun takeSharedImages(context: Context, onResult: (Result<SharedImagesResult>) -> Unit) {
    val appContext = context.applicationContext
    executor.execute {
      val result = runCatching { drain(appContext) }
      main.post { onResult(result) }
    }
  }

  private fun notifyCallbacks() {
    main.post {
      for (callback in callbacks) callback.callOnUI()
    }
  }

  /** Collects `EXTRA_STREAM` (single or list) and clip data, dropping duplicates. */
  @Suppress("DEPRECATION")
  private fun collectUris(intent: Intent): List<Uri> {
    val uris = LinkedHashSet<Uri>()
    // Reading the raw extra keeps this correct whether the sender used a single
    // URI or a list, without deprecated per-type bundle accessors.
    when (val raw = intent.extras?.get(Intent.EXTRA_STREAM)) {
      is Uri -> uris.add(raw)
      is List<*> -> for (value in raw) if (value is Uri) uris.add(value)
    }
    val clip = intent.clipData
    if (clip != null) {
      for (index in 0 until clip.itemCount) {
        clip.getItemAt(index).uri?.let { uris.add(it) }
      }
    }
    return uris.toList()
  }

  /**
   * Drops handles a framework replay could read again: Activity recreation,
   * `singleTask` re-delivery and process restore.
   */
  private fun clearIntent(intent: Intent) {
    intent.action = null
    intent.data = null
    intent.clipData = null
    intent.removeExtra(Intent.EXTRA_STREAM)
  }

  private fun importImages(context: Context, uris: List<Uri>): List<ScanPage> {
    val store = ReceiptImageStore(context)
    val resolver = context.contentResolver
    val pages = mutableListOf<ScanPage>()
    for (uri in uris) {
      if (pages.size >= MAX_SHARED_IMAGES) break
      val type = runCatching { resolver.getType(uri) }.getOrNull()
      if (type != null && !type.startsWith("image/")) {
        Log.w(TAG, "Se ignora el archivo compartido de tipo $type.")
        continue
      }
      try {
        pages.add(store.save(uri))
      } catch (error: Throwable) {
        Log.w(TAG, "No se pudo guardar la imagen compartida.", error)
      }
    }
    return pages
  }

  /**
   * Appends freshly imported pages to the queue and publishes it atomically:
   * a share that arrives before the previous one is drained never loses images.
   */
  private fun persistPending(
    context: Context,
    pages: List<ScanPage>,
    errorMessage: String,
    destination: String,
  ) {
    val file = pendingFile(context)
    val directory = file.parentFile
    if (directory == null || (!directory.isDirectory && !directory.mkdirs())) {
      Log.w(TAG, "No se pudo preparar el directorio de comprobantes compartidos.")
      return
    }

    val queued = readQueuedPages(file).toMutableList()
    // A queue that already holds pages from a different origin drains as a
    // regular share (""); only a single-origin queue keeps its destination.
    // Computed before appending so `queued` still describes the old queue.
    val finalDestination =
      if (queued.isEmpty() || queuedDestination(file) == destination) destination else ""
    for (page in pages) queued.add(page.toJson())
    val overflow = (queued.size - MAX_QUEUED_PAGES).coerceAtLeast(0)
    val dropped = if (overflow > 0) queued.subList(0, overflow).toList() else emptyList()
    val kept = if (overflow > 0) queued.subList(overflow, queued.size).toList() else queued
    val payload =
      JSONObject()
        .put("pages", JSONArray().apply { for (entry in kept) put(entry) })
        .put("error", if (kept.isEmpty()) errorMessage else "")
        .put("destination", finalDestination)

    val temporary = File(directory, "${file.name}.tmp")
    try {
      temporary.writeText(payload.toString(), Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        // Some file systems refuse to replace an existing target.
        file.delete()
        if (!temporary.renameTo(file)) {
          Log.w(TAG, "No se pudo publicar la cola de comprobantes compartidos.")
          return
        }
      }
    } catch (error: Throwable) {
      Log.w(TAG, "No se pudo escribir la cola de comprobantes compartidos.", error)
      return
    } finally {
      if (temporary.exists()) temporary.delete()
    }

    // Pages pushed out of the queue were never handed to JS, so nothing else
    // references them and their files can be removed.
    val store = ReceiptImageStore(context)
    for (entry in dropped) {
      val fileName = entry.optString("fileName")
      if (fileName.isEmpty()) continue
      runCatching { store.delete(fileName) }
    }
  }

  private fun drain(context: Context): SharedImagesResult {
    val file = pendingFile(context)
    val directory = file.parentFile
    val rawPayloads = mutableListOf<String>()
    // Recover leftovers from a crash mid-drain before touching the live queue.
    directory
      ?.listFiles { candidate -> candidate.name.startsWith("draining-") }
      ?.sortedBy { it.name }
      ?.forEach { leftover ->
        runCatching { leftover.readText(Charsets.UTF_8) }
          .getOrNull()
          ?.takeIf { it.isNotBlank() }
          ?.let { rawPayloads.add(it) }
        runCatching { leftover.delete() }
      }
    if (file.isFile) {
      val draining = File(directory, "draining-${System.currentTimeMillis()}.json")
      val source =
        if (file.renameTo(draining)) {
          draining
        } else {
          file
        }
      runCatching { source.readText(Charsets.UTF_8) }
        .getOrNull()
        ?.takeIf { it.isNotBlank() }
        ?.let { rawPayloads.add(it) }
      if (!source.delete()) {
        Log.w(TAG, "No se pudo borrar la cola de comprobantes compartidos.")
      }
    }
    if (rawPayloads.isEmpty()) {
      return SharedImagesResult(pages = emptyArray(), error = "", destination = "")
    }

    val store = ReceiptImageStore(context)
    val pages = mutableListOf<ScanPage>()
    val destinations = LinkedHashSet<String>()
    var fallbackError = ""
    var parsedAny = false
    for (raw in rawPayloads) {
      val payload =
        try {
          JSONObject(raw)
        } catch (error: Throwable) {
          Log.w(TAG, "La cola de comprobantes compartidos estaba dañada.", error)
          continue
        }
      parsedAny = true
      val array = payload.optJSONArray("pages") ?: JSONArray()
      var payloadHasPage = false
      for (index in 0 until array.length()) {
        val entry = array.optJSONObject(index) ?: continue
        val page = entry.toScanPage(store) ?: continue
        pages.add(page)
        payloadHasPage = true
      }
      if (payloadHasPage) {
        destinations.add(payload.optString("destination", ""))
      } else if (fallbackError.isBlank()) {
        fallbackError = payload.optString("error", "")
      }
    }
    if (!parsedAny) {
      return SharedImagesResult(pages = emptyArray(), error = NOTHING_IMPORTED, destination = "")
    }
    val error = if (pages.isEmpty()) fallbackError.ifBlank { NOTHING_IMPORTED } else ""
    val destination = if (destinations.size == 1) destinations.first() else ""
    return SharedImagesResult(pages = pages.toTypedArray(), error = error, destination = destination)
  }

  private fun readQueuedPages(file: File): List<JSONObject> {
    if (!file.isFile) return emptyList()
    val raw = runCatching { file.readText(Charsets.UTF_8) }.getOrNull() ?: return emptyList()
    val array = runCatching { JSONObject(raw).optJSONArray("pages") }.getOrNull() ?: return emptyList()
    val entries = mutableListOf<JSONObject>()
    for (index in 0 until array.length()) {
      array.optJSONObject(index)?.let { entries.add(it) }
    }
    return entries
  }

  /** Destination stored with the queued pages; "" when absent (legacy queues too). */
  private fun queuedDestination(file: File): String {
    if (!file.isFile) return ""
    val raw = runCatching { file.readText(Charsets.UTF_8) }.getOrNull() ?: return ""
    return runCatching { JSONObject(raw).optString("destination", "") }.getOrNull() ?: ""
  }

  private fun pendingFile(context: Context): File =
    File(File(context.filesDir, DIRECTORY_NAME), PENDING_FILE_NAME)

  private fun ScanPage.toJson(): JSONObject =
    JSONObject()
      .put("fileName", fileName)
      .put("thumbnailFileName", thumbnailFileName)
      .put("contentHash", contentHash)
      .put("width", width)
      .put("height", height)

  /** Rebuilds a page only when both files still exist in the receipt store. */
  private fun JSONObject.toScanPage(store: ReceiptImageStore): ScanPage? {
    val fileName = optString("fileName")
    val thumbnailFileName = optString("thumbnailFileName")
    if (fileName.isEmpty() || thumbnailFileName.isEmpty()) return null
    return try {
      if (!store.fileFor(fileName).isFile) {
        Log.w(TAG, "Falta la imagen compartida $fileName.")
        return null
      }
      if (!store.fileFor(thumbnailFileName).isFile) {
        Log.w(TAG, "Falta la miniatura de la imagen compartida $fileName.")
        return null
      }
      ScanPage(
        fileName = fileName,
        thumbnailFileName = thumbnailFileName,
        contentHash = optString("contentHash"),
        width = optDouble("width", 0.0),
        height = optDouble("height", 0.0),
      )
    } catch (error: Throwable) {
      Log.w(TAG, "La entrada de la cola de comprobantes compartidos no es válida.", error)
      null
    }
  }
}
