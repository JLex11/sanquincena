package com.sanquincena

import android.app.Application
import android.content.Context
import androidx.appcompat.app.AppCompatDelegate
import com.margelo.nitro.renderer.applyNightMode
import com.margelo.nitro.storage.StorageModule
import com.tencent.mmkv.MMKV
import com.tencent.mmkv.MMKVLogLevel
import org.json.JSONObject
import java.security.MessageDigest

class SanQuincenaApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    // Reconcile the OS splash theme with MMKV before the first Activity.
    applyStoredNightMode(this)
  }

  companion object {
    /** The JavaScript store that holds `AppPreferences` (see `src/storage/kv.ts`). */
    private const val MAIN_STORE_ID = "sanquincena.main"
    private const val PREFERENCES_KEY = "sanquincena:preferences"
    private const val THEME_MODE_KEY = "themeMode"

    /**
     * Nitro's MMKV wrapper names its files after the SHA-256 of the JavaScript
     * store id, so the native side can open the same file before JavaScript runs.
     */
    private val mainStoreFile: String by lazy {
      val digest = MessageDigest.getInstance("SHA-256")
        .digest(MAIN_STORE_ID.toByteArray())
        .joinToString("") { byte -> "%02x".format(byte) }
      "nitro-ui-storage-" + digest
    }

    internal fun storedThemeMode(context: Context): String = runCatching {
      StorageModule.initialize(context)
      // MMKV logs dozens of lines per launch; they are useful in development
      // but pure I/O on the main thread in production. The level resets when
      // the native library initializes, so it has to be set afterwards.
      MMKV.setLogLevel(MMKVLogLevel.LevelNone)
      val store = MMKV.mmkvWithID(mainStoreFile, MMKV.MULTI_PROCESS_MODE)
        ?: return@runCatching "auto"
      val raw = store.getString(PREFERENCES_KEY, null) ?: return@runCatching "auto"
      JSONObject(raw).optString(THEME_MODE_KEY, "auto")
    }.getOrDefault("auto")

    internal fun nightModeFor(themeMode: String): Int = when (themeMode) {
      "light" -> AppCompatDelegate.MODE_NIGHT_NO
      "dark" -> AppCompatDelegate.MODE_NIGHT_YES
      else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
    }

    internal fun applyStoredNightMode(context: Context) {
      applyNightMode(context, nightModeFor(storedThemeMode(context)))
    }
  }
}
