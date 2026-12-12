package com.margelo.nitro.app.localassistantmodel

import android.content.Context
import java.io.File
import java.io.IOException
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import javax.net.ssl.HttpsURLConnection

/**
 * Owns the on-disk GGUF file under files/local-model/:
 *
 *   model.gguf.part                      (in-flight download/import)
 *   sanquincena-gemma3-270m-v2-q8_0.gguf (legacy or custom model)
 *   sanquincena-gemma3-270m-v31-q8_0.gguf (verified v3.1)
 *
 * Downloads stream with HttpsURLConnection into the .part file, verify
 * SHA-256 when the caller supplies one, and finish with an atomic
 * rename within the same directory, so a cancelled or corrupt transfer
 * can never clobber a previously installed model. A fresh instance is
 * used per operation by HybridLocalAssistantModel; [cancelled] and the
 * live connection are volatile because cancelDownload() is invoked
 * from the JS thread while the copy loop runs on an IO thread.
 */
class ModelDownloader(
  context: Context,
  private val commitOnEngine: (() -> Unit) -> Unit = { it() },
) {
  private val appContext: Context = context.applicationContext

  @Volatile private var cancelled = false
  @Volatile private var connection: HttpsURLConnection? = null

  val modelDir: File
    get() {
      val dir = File(appContext.filesDir, MODEL_DIR_NAME)
      if (!dir.exists()) {
        dir.mkdirs()
      }
      return dir
    }

  val partFile: File
    get() = File(modelDir, PART_FILE_NAME)

  fun isCancelled(): Boolean = cancelled

  /**
   * Signal the copy loop (if any) to abort, drop the HTTP connection so
   * a blocked read() wakes up. The download loop cleans up the
   * in-flight file before the next disk operation begins.
   */
  fun cancel() {
    cancelled = true
    try {
      connection?.disconnect()
    } catch (_: Throwable) {
      // Disconnect is best-effort; the flag alone stops the loop.
    }
  }

  /**
   * Streams [url] into model.gguf.part, emitting progress at most every
   * ~100 ms, verifies SHA-256 when [expectedSha256] is not blank, then
   * atomically renames .part to the installed model file.
   *
   * @throws IOException on HTTP errors, cancellation, size mismatch,
   *         SHA-256 mismatch or rename failure (.part is removed).
   */
  @Throws(IOException::class)
  fun download(
    url: String,
    expectedSha256: String,
    onProgress: (LocalModelDownloadProgress) -> Unit,
  ): Boolean {
    val trimmedUrl = url.trim()
    if (trimmedUrl.isEmpty()) {
      throw IOException("download_url_empty")
    }
    val parsedUrl =
      try {
        URL(trimmedUrl)
      } catch (error: Throwable) {
        throw IOException("invalid_url", error)
      }
    val part = partFile
    if (part.exists()) {
      part.delete()
    }

    val digest = MessageDigest.getInstance("SHA-256")

    var downloaded = 0L
    var lastEmitMs = 0L
    try {
      val opened = openDownloadConnection(parsedUrl)
      val total = opened.contentLength.toLong()
      if (total > 0L) {
        lastEmitMs = System.currentTimeMillis()
        onProgress(progressOf(downloaded, total))
      }

      opened.inputStream.use { input ->
        part.outputStream().use { output ->
          val buffer = ByteArray(128 * 1024)
          while (true) {
            if (cancelled) {
              throw IOException("download_cancelled")
            }
            val read = input.read(buffer)
            if (read == -1) {
              break
            }
            if (read == 0) {
              continue
            }
            output.write(buffer, 0, read)
            digest.update(buffer, 0, read)
            downloaded += read.toLong()
            val now = System.currentTimeMillis()
            if (now - lastEmitMs >= 100L) {
              lastEmitMs = now
              onProgress(progressOf(downloaded, total))
            }
          }
          output.flush()
        }
      }

      if (cancelled) {
        throw IOException("download_cancelled")
      }
      if (total > 0L && downloaded != total) {
        throw IOException("download_size_mismatch")
      }
      install(part, digest, expectedSha256)
      onProgress(progressOf(downloaded, total))
      return true
    } catch (error: Throwable) {
      try {
        part.delete()
      } catch (_: Throwable) {
        // Nothing else can be done; the next attempt truncates .part.
      }
      throw error
    } finally {
      try {
        connection?.disconnect()
      } catch (_: Throwable) {
        // Already disconnected by cancel() or by the stack.
      } finally {
        connection = null
      }
    }
  }

  private fun openDownloadConnection(initialUrl: URL): HttpsURLConnection {
    var url = initialUrl
    for (redirects in 0..MAX_REDIRECTS) {
      if (url.protocol != "https") {
        throw IOException("unsupported_protocol")
      }
      val opened = url.openConnection() as HttpsURLConnection
      connection = opened
      if (cancelled) {
        throw IOException("download_cancelled")
      }
      opened.instanceFollowRedirects = false
      opened.connectTimeout = 15_000
      opened.readTimeout = 60_000
      opened.setRequestProperty("Accept", "application/octet-stream")

      val code = opened.responseCode
      if (code in 200..299) return opened
      if (code !in REDIRECT_CODES) throw IOException("http_" + code)
      if (redirects == MAX_REDIRECTS) throw IOException("too_many_redirects")
      val location = opened.getHeaderField("Location")?.takeIf { it.isNotBlank() }
        ?: throw IOException("redirect_location_missing")
      url = URL(url, location)
      opened.disconnect()
      connection = null
    }
    throw IOException("too_many_redirects")
  }

  /**
   * Copies a local .gguf file (QA only, e.g. pushed with `adb push`)
   * into files/local-model/ under the installed model name, through a
   * temporary file + atomic rename like [download].
   *
   * @throws IOException if the source is missing, is not a .gguf file,
   *         was cancelled, or the rename fails.
   */
  @Throws(IOException::class)
  fun importLocal(sourcePath: String): Boolean {
    val rawPath = sourcePath.trim()
    val externalDir = appContext.getExternalFilesDir(null)
    val direct = File(rawPath)
    val source =
      when {
        direct.isFile -> direct
        externalDir != null && File(externalDir, direct.name).isFile ->
          File(externalDir, direct.name)
        else -> throw IOException("local_model_not_found")
      }
    if (!source.name.lowercase(Locale.US).endsWith(".gguf")) {
      throw IOException("invalid_model_extension")
    }
    val digest = MessageDigest.getInstance("SHA-256")
    val tmp = File(modelDir, IMPORT_TMP_FILE_NAME)
    if (tmp.exists()) {
      tmp.delete()
    }
    try {
      source.inputStream().use { input ->
        tmp.outputStream().use { output ->
          val buffer = ByteArray(128 * 1024)
          while (true) {
            if (cancelled) {
              throw IOException("download_cancelled")
            }
            val read = input.read(buffer)
            if (read == -1) {
              break
            }
            if (read == 0) {
              continue
            }
            output.write(buffer, 0, read)
            digest.update(buffer, 0, read)
          }
          output.flush()
        }
      }
      install(tmp, digest, "")
      return true
    } catch (error: Throwable) {
      try {
        tmp.delete()
      } catch (_: Throwable) {
        // Next attempt truncates the temp file.
      }
      throw error
    }
  }

  private fun install(tmp: File, digest: MessageDigest, expectedSha256: String) {
    if (tmp.length() <= 0L) throw IOException("local_model_empty")
    val actual = toHex(digest.digest())
    if (expectedSha256.isNotBlank() && !actual.equals(expectedSha256.trim(), ignoreCase = true)) {
      throw IOException("sha256_mismatch")
    }
    val legacy = File(modelDir, LEGACY_FILE_NAME)
    val v31 = File(modelDir, V31_FILE_NAME)
    commitOnEngine {
      if (cancelled) throw IOException("download_cancelled")
      // v3.1 takes precedence if the process dies between rename and cleanup.
      // Switching back to a custom model commits only when v3.1 is removed.
      val isV31 = actual == V31_SHA256
      val dest = if (isV31) v31 else legacy
      if (!tmp.renameTo(dest)) throw IOException("model_rename_failed")
      if (isV31) {
        legacy.delete()
      } else if (v31.exists() && !v31.delete()) {
        legacy.delete()
        throw IOException("model_replace_failed")
      }
    }
  }

  fun deleteModelFiles(): Boolean {
    val files = listOf(PART_FILE_NAME, IMPORT_TMP_FILE_NAME, LEGACY_FILE_NAME, V31_FILE_NAME)
      .map { File(modelDir, it) }
    files.forEach { it.delete() }
    return files.none { it.exists() }
  }

  private fun progressOf(
    downloaded: Long,
    total: Long,
  ): LocalModelDownloadProgress {
    val progress =
      if (total > 0L) {
        (downloaded.toDouble() / total.toDouble()).coerceIn(0.0, 1.0)
      } else {
        -1.0
      }
    return LocalModelDownloadProgress(
      bytesDownloaded = downloaded.toDouble(),
      totalBytes = total.toDouble(),
      progress = progress,
    )
  }

  private fun toHex(bytes: ByteArray): String {
    val out = StringBuilder(bytes.size * 2)
    for (byte in bytes) {
      out.append(String.format(Locale.US, "%02x", byte.toInt() and 0xFF))
    }
    return out.toString()
  }

  companion object {
    private const val MAX_REDIRECTS = 5
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)
    const val MODEL_DIR_NAME = "local-model"
    private const val LEGACY_FILE_NAME = "sanquincena-gemma3-270m-v2-q8_0.gguf"
    internal const val V31_FILE_NAME = "sanquincena-gemma3-270m-v31-q8_0.gguf"
    private const val V31_SHA256 = "80f43ff3af2b43418429c2be82b8b7fd32597dbf51c2897369c75333ae5e9f44"
    const val PART_FILE_NAME = "model.gguf.part"
    const val IMPORT_TMP_FILE_NAME = "sanquincena-gemma3-270m-v2-q8_0.gguf.import.tmp"

    fun modelDir(context: Context): File =
      File(context.applicationContext.filesDir, MODEL_DIR_NAME)

    fun partFile(context: Context): File =
      File(modelDir(context), PART_FILE_NAME)

    /** The installed model file, or null when nothing usable is stored. */
    fun installedModelFile(context: Context): File? {
      val dir = modelDir(context)
      val v31 = File(dir, V31_FILE_NAME)
      if (v31.isFile && v31.length() > 0L) return v31
      val file = File(dir, LEGACY_FILE_NAME)
      return if (file.isFile && file.length() > 0L) file else null
    }
  }
}
