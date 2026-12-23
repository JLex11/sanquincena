package com.margelo.nitro.app.backupfiles

import android.net.Uri
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import com.margelo.nitro.core.Promise
import java.io.ByteArrayOutputStream
import java.nio.charset.CodingErrorAction
import java.util.concurrent.Executors

class BackupPickerFragment : Fragment() {
  private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    val result = PendingOperation.importResult
    PendingOperation.importResult = null
    if (result == null) {
      finish()
    } else if (uri == null) {
      result.resolve("")
      finish()
    } else {
      val resolver = requireContext().applicationContext.contentResolver
      io.execute {
        try {
          val bytes = resolver.openInputStream(uri)?.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              require(output.size() + count <= MAX_FILE_BYTES) { "El archivo supera el límite de 10 MB." }
              output.write(buffer, 0, count)
            }
            output.toByteArray()
          }
            ?: throw IllegalStateException("No se pudo abrir el archivo.")
          require(bytes.size <= MAX_FILE_BYTES) { "El archivo supera el límite de 10 MB." }
          require(bytes.isNotEmpty()) { "El archivo de respaldo está vacío." }
          val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
          result.resolve(decoder.decode(java.nio.ByteBuffer.wrap(bytes)).toString())
        } catch (error: Exception) { result.reject(error) }
        activity?.runOnUiThread { finish() }
      }
    }
  }

  private val createJsonDocument =
    registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
      writeExportedDocument(uri)
    }

  private val createCsvDocument =
    registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
      writeExportedDocument(uri)
    }

  private fun writeExportedDocument(uri: Uri?) {
    val result = PendingOperation.exportResult
    val content = PendingOperation.exportBytes
    PendingOperation.exportResult = null
    PendingOperation.exportBytes = null
    if (result == null || content == null) {
      finish()
    } else if (uri == null) {
      result.resolve(false)
      finish()
    } else {
      val resolver = requireContext().applicationContext.contentResolver
      io.execute {
        try {
          resolver.openOutputStream(uri, "wt")?.use { it.write(content) }
            ?: throw IllegalStateException("No se pudo guardar el archivo.")
          result.resolve(true)
        } catch (error: Exception) { result.reject(error) }
        activity?.runOnUiThread { finish() }
      }
    }
  }

  fun beginImport(result: Promise<String>) {
    PendingOperation.importResult = result
  }

  fun beginExport(bytes: ByteArray, result: Promise<Boolean>) {
    PendingOperation.exportBytes = bytes
    PendingOperation.exportResult = result
  }

  fun launchImport() = openDocument.launch(arrayOf("application/json", "text/plain"))
  fun launchExport() = createJsonDocument.launch("SanQuincena-respaldo.json")
  fun launchExportCsv(fileName: String) = createCsvDocument.launch(sanitizeFileName(fileName))

  private fun sanitizeFileName(raw: String): String {
    val trimmed = raw.trim().substringAfterLast('/').substringAfterLast('\\')
    if (trimmed.isEmpty()) return DEFAULT_CSV_NAME
    return if (trimmed.endsWith(".csv", ignoreCase = true)) trimmed else "$trimmed.csv"
  }

  private fun finish() {
    if (!isAdded) return
    runCatching {
      parentFragmentManager.beginTransaction().remove(this).commitAllowingStateLoss()
    }
  }

  override fun onDestroy() {
    val isRecreating = activity?.isChangingConfigurations == true
    val permanentRemoval = !isRecreating && (activity?.isFinishing == true || isRemoving)
    if (permanentRemoval) {
      PendingOperation.importResult?.reject(
        IllegalStateException("El selector de archivo se cerró antes de finalizar."),
      )
      PendingOperation.exportResult?.reject(
        IllegalStateException("El selector de archivo se cerró antes de finalizar."),
      )
      PendingOperation.clear()
    }
    super.onDestroy()
  }

  companion object {
    const val MAX_FILE_BYTES = 10_000_000
    private const val DEFAULT_CSV_NAME = "sanquincena-movimientos.csv"
    private val io = Executors.newSingleThreadExecutor()
  }

  /**
   * Process-level holder so Activity/Fragment recreation while the system
   * document picker is open still settles the original promise.
   */
  internal object PendingOperation {
    @Volatile var importResult: Promise<String>? = null
    @Volatile var exportResult: Promise<Boolean>? = null
    @Volatile var exportBytes: ByteArray? = null

    fun clear() {
      importResult = null
      exportResult = null
      exportBytes = null
    }
  }
}
