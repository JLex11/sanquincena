package com.margelo.nitro.app.backupfiles

import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import com.margelo.nitro.core.Promise
import java.io.ByteArrayOutputStream
import java.nio.charset.CodingErrorAction
import java.util.concurrent.Executors

class BackupPickerFragment : Fragment() {
  private var importResult: Promise<String>? = null
  private var exportResult: Promise<Boolean>? = null
  private var exportBytes: ByteArray? = null
  private val io = Executors.newSingleThreadExecutor()

  private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    val result = importResult
    importResult = null
    if (result == null) {
      finish()
    } else if (uri == null) {
      result?.resolve("")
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
              require(output.size() + count <= 10_000_000) { "El archivo supera el límite de 10 MB." }
              output.write(buffer, 0, count)
            }
            output.toByteArray()
          }
            ?: throw IllegalStateException("No se pudo abrir el archivo.")
          require(bytes.size <= 10_000_000) { "El archivo supera el límite de 10 MB." }
          require(bytes.isNotEmpty()) { "El archivo de respaldo está vacío." }
          val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
          result?.resolve(decoder.decode(java.nio.ByteBuffer.wrap(bytes)).toString())
        } catch (error: Exception) { result?.reject(error) }
        activity?.runOnUiThread { finish() }
      }
    }
  }

  private val createDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
    val result = exportResult
    val content = exportBytes
    exportResult = null
    exportBytes = null
    if (result == null || content == null) {
      finish()
    } else if (uri == null) {
      result?.resolve(false)
      finish()
    } else {
      val resolver = requireContext().applicationContext.contentResolver
      io.execute {
        try {
          resolver.openOutputStream(uri, "wt")?.use { it.write(content) }
            ?: throw IllegalStateException("No se pudo guardar el archivo.")
          result?.resolve(true)
        } catch (error: Exception) { result?.reject(error) }
        activity?.runOnUiThread { finish() }
      }
    }
  }

  fun beginImport(result: Promise<String>) { importResult = result }
  fun beginExport(bytes: ByteArray, result: Promise<Boolean>) { exportBytes = bytes; exportResult = result }
  fun launchImport() = openDocument.launch(arrayOf("application/json", "text/plain"))
  fun launchExport() = createDocument.launch("SanQuincena-respaldo.json")

  private fun finish() {
    if (isAdded && !parentFragmentManager.isStateSaved) parentFragmentManager.beginTransaction().remove(this).commit()
  }

  override fun onDestroy() {
    importResult?.reject(IllegalStateException("El selector de archivo se cerró antes de finalizar."))
    exportResult?.reject(IllegalStateException("El selector de archivo se cerró antes de finalizar."))
    importResult = null
    exportResult = null
    io.shutdown()
    super.onDestroy()
  }
}
