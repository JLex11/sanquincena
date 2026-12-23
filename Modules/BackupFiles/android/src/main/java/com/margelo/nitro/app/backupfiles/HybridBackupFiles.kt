package com.margelo.nitro.app.backupfiles

import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors

class HybridBackupFiles : HybridBackupFilesSpec() {
  override fun importJson(): Promise<String> {
    val result = Promise<String>()
    Handler(Looper.getMainLooper()).post {
      val activity = runCatching { AndroidHost.activity }.getOrNull()
      if (activity == null) {
        result.reject(IllegalStateException("No hay una actividad para mostrar el selector de archivos."))
        return@post
      }
      val picker = BackupPickerFragment()
      try {
        picker.beginImport(result)
        activity.supportFragmentManager.beginTransaction().add(picker, null).commitNow()
        picker.launchImport()
      } catch (error: Exception) {
        BackupPickerFragment.PendingOperation.clear()
        runCatching {
          activity.supportFragmentManager.beginTransaction().remove(picker).commitAllowingStateLoss()
        }
        result.reject(error)
      }
    }
    return result
  }

  override fun exportJson(json: String): Promise<Boolean> =
    exportUtf8(
      content = json,
      tooLargeMessage = "El respaldo supera el límite de 10 MB y no se puede exportar como archivo.",
      launch = { it.launchExport() },
    )

  override fun exportCsv(csv: String, fileName: String): Promise<Boolean> =
    exportUtf8(
      content = csv,
      tooLargeMessage = "El archivo CSV supera el límite de 10 MB y no se puede exportar.",
      launch = { it.launchExportCsv(fileName) },
    )

  private fun exportUtf8(
    content: String,
    tooLargeMessage: String,
    launch: (BackupPickerFragment) -> Unit,
  ): Promise<Boolean> {
    val result = Promise<Boolean>()
    io.execute {
      try {
        require(content.length <= BackupPickerFragment.MAX_FILE_BYTES) { tooLargeMessage }
        val bytes = content.toByteArray(Charsets.UTF_8)
        require(bytes.size <= BackupPickerFragment.MAX_FILE_BYTES) { tooLargeMessage }
        Handler(Looper.getMainLooper()).post {
          val activity = runCatching { AndroidHost.activity }.getOrNull()
          if (activity == null) {
            result.reject(IllegalStateException("No hay una actividad para guardar el archivo."))
            return@post
          }
          val picker = BackupPickerFragment()
          try {
            picker.beginExport(bytes, result)
            activity.supportFragmentManager.beginTransaction().add(picker, null).commitNow()
            launch(picker)
          } catch (error: Exception) {
            BackupPickerFragment.PendingOperation.clear()
            runCatching {
              activity.supportFragmentManager.beginTransaction().remove(picker).commitAllowingStateLoss()
            }
            result.reject(error)
          }
        }
      } catch (error: Exception) { result.reject(error) }
    }
    return result
  }

  companion object : HybridBackupFilesSpec.Companion {
    private val io = Executors.newSingleThreadExecutor()
    override fun constructor() = HybridBackupFiles()
  }
}
