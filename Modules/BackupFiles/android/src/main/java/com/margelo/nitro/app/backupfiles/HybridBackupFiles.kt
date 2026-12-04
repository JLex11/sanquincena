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
      try {
        val picker = BackupPickerFragment()
        picker.beginImport(result)
        AndroidHost.activity.supportFragmentManager.beginTransaction().add(picker, null).commitNow()
        picker.launchImport()
      } catch (error: Exception) { result.reject(error) }
    }
    return result
  }

  override fun exportJson(json: String): Promise<Boolean> {
    val result = Promise<Boolean>()
    io.execute {
      try {
        require(json.length <= 10_000_000) { "El respaldo supera el límite de 10 MB y no se puede exportar como archivo." }
        val bytes = json.toByteArray(Charsets.UTF_8)
        require(bytes.size <= 10_000_000) { "El respaldo supera el límite de 10 MB y no se puede exportar como archivo." }
        Handler(Looper.getMainLooper()).post {
          try {
            val picker = BackupPickerFragment()
            picker.beginExport(bytes, result)
            AndroidHost.activity.supportFragmentManager.beginTransaction().add(picker, null).commitNow()
            picker.launchExport()
          } catch (error: Exception) { result.reject(error) }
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
